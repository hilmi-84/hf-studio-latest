# STAGE 13 — ADVANCED GRAPHICS

> **Status:** `APPROVED`  
> **Version:** `0.13.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Stage sebelumnya:** Stage 12 (`Approved / Complete`)  
> **Stage berikutnya:** Stage 14 (`READY FOR REVIEW`)  
> **Live Preview:** `MANUAL VERIFICATION REQUIRED` (menunggu konfirmasi pengguna — *headless browser* tidak tersedia di kontainer)

---

## 1. Pre-Implementation Audit Summary

Sebelum mengubah kode, audit dilakukan terhadap dokumentasi (`PROJECT`, `ROADMAP`, `ARCHITECTURE`, `DATABASE`, `DESIGN_SYSTEM`, `TESTING`, `DEVELOPMENT_LOG`, `DECISIONS`, `FULL/MASTER-PROJECT-CONTEXT`) serta seluruh source code aktual:

- **Stack & Mount**: Node.js `v22.24.0`, Express 4, EJS 7, CSS3, Vanilla JS ES Modules, Canvas 2D, SVG, SQLite (`better-sqlite3`), Drizzle ORM. Seluruh `/packages` di-mount statis di `apps/server/src/app.js`.
- **Database**: Tidak ada perubahan skema SQLite / migrasi Drizzle diperlukan. Seluruh data Stage 13 (`NODE_TYPES.VECTOR`, `vectorPath`, `metadata.isMask`, `metadata.maskType`, `fills` bertipe `GRADIENT_LINEAR` / `GRADIENT_RADIAL` / `IMAGE`) tersimpan utuh dalam kolom JSON `pages.nodes_json` yang sudah ada.
- **Backward Compatibility**: Dokumen lama (solid fill, shapes, frames, text, lines, groups) tetap valid 100% dan dirender identik. `metadata.json` (`"name": "Figmi"`), marker `data-stage="STAGE-10.5"`, dan `/api/health` dipertahankan.
- **Baseline Tests**: `176/176` tests PASS sebelum implementasi dimulai.

---

## 2. Deliverables Implemented

### 2.1 `@hf-fig/graphics-engine` (`packages/graphics-engine/src/`)
Package murni bebas DOM/Canvas/Express/SQLite:
- `constants.js` — konstanta `FILL_TYPES`, `IMAGE_SCALE_MODES`, `BOOLEAN_OPERATIONS`, `ANCHOR_TYPES`, `MASK_TYPES`.
- `vectorPath.js` — struktur `vectorPath` (`fillRule`, `contours[]` berisi `{ closed, segments[] }` dengan koordinat **absolut lokal** `x, y, handleIn, handleOut, type`), normalisasi, validasi ketat, konversi shape (`RECTANGLE`/`ELLIPSE`) ke vector, edit anchor/handle (`moveVectorAnchor`, `moveVectorHandle({ breakMirror })`, `setVectorAnchorType`, `insertVectorAnchorOnEdge`, `deleteVectorAnchor`, `toggleContourClosed`), `distancePointToContourEdge`, `hitTestVectorPath`, dan kalkulasi bounds.
- `booleanOps.js` — implementasi geometri planar edge-split + winding/evenodd nyata untuk `UNION`, `SUBTRACT`, `INTERSECT`, dan `EXCLUDE` pada 2+ shape/path tertutup (mendukung lubang tengah/holes, multi-shape 3+, `ELLIPSE`, dan rotasi), dengan validasi tipe/kondisi gagal yang menjaga node sumber tidak berubah.
- `fills.js` — helper `SOLID`, `GRADIENT_LINEAR` (`start`/`end`), `GRADIENT_RADIAL` (`center`/`radius`), `IMAGE` (`assetId`, `scaleMode`: `FILL`/`FIT`/`CROP`/`TILE`, `scale`, `offsetX`, `offsetY`, `crop`), CRUD multi-stop (`addGradientStop`, `updateGradientStop`, `removeGradientStop`), `getLinearGradientAngleDeg`, `computeImageDrawRects`, validasi keamanan (menolak `storagePath`/`filePath` mentah dan traversal `assetId`), serta `collectReferencedAssetIds()`.
- `masking.js` — aturan masking berbasis `DEC-010` revised stacking order (`index 0` frontmost, mask memotong sibling di atasnya), `isMaskEligibleNode`, `isMaskNode`, `buildSiblingMaskRuns()`, dan `collectMaskedSiblingIds()` (`Map<childId, maskNodeId>`).

### 2.2 Document Engine & Canvas Engine
- **`packages/document-engine/src/{constants,validation,serialization,engine}.js`**: Mendukung `NODE_TYPES.VECTOR`, validasi `vectorPath` ketat, validasi fill baru (backward-compatible dengan solid fill lama), dan round-trip JSON/SQLite tanpa kehilangan editabilitas.
- **`packages/canvas-engine/src/{constants,styleResolver,clipping,shapeRenderer,nodeRenderer,pageRenderer,hitTest,renderer,canvasEngine}.js`**:
  - Rendering `VECTOR` via `bezierCurveTo`/`lineTo` dengan dukungan `fillRule`, zoom, pan, rotasi, dan clipping.
  - Rendering mask terisolasi di dalam `ctx.save()` / `ctx.clip()` / `ctx.restore()`, tanpa kebocoran keluar area mask; mask tersembunyi menyembunyikan konten yang dimask.
  - Rendering `GRADIENT_LINEAR` (`createLinearGradient`) dan `GRADIENT_RADIAL` (`createRadialGradient`) mengikuti koordinat & transform node.
  - Rendering `IMAGE` fill via `imageProvider` opsional (`FILL`, `FIT`, `CROP`, `TILE`) dengan placeholder aman saat asset loading/hilang.
  - Hit-testing akurat untuk `VECTOR` dan konten yang berada di dalam mask/clip.

### 2.3 Editor Core (`packages/editor-core/src/`)
- `vector/vectorEditSession.js` — sesi draft Pen Tool (`Escape` batal tanpa mutasi dokumen, `Enter`/klik titik awal commit) dan edit anchor/handle.
- `graphics/graphicsOperations.js` — `canPerformBooleanOperation`, `executeBooleanOperation` (atomik via `createCompositeCommand` + `historyManager.record(..., { coalesce: false })`), `toggleNodeAsMask`, `convertShapeToVector`, `setPrimaryFillType`, `updatePrimaryFill`.
- Terintegrasi dengan `history/{historyConstants,historySnapshots}.js`, `properties/propertyOperations.js`, dan `selection/{resizeOperation,selectionEngine}.js`.

### 2.4 Server Asset Reference Protection
- **`apps/server/src/services/assetService.js`**: `deleteUserAsset()` memindai seluruh `pages.nodes_json` milik user menggunakan `collectReferencedAssetIds()` dan menolak penghapusan asset yang masih direferensikan dengan `HTTP 409 ASSET_IN_USE` (`{ assetId, referencingPages }`). Tidak ada `storagePath` yang pernah diekspos ke API publik.

### 2.5 Editor UI Integration (UI3 Dark Design System)
- **Tools**: `packages/shared/src/tools.js` mengaktifkan tool `pen` (`status: 'active'`).
- **Views**: `svg-sprite.ejs`, `canvas-viewport.ejs` (`<svg data-vector-overlay>`), `inspector/fill.ejs` (pemilih `SOLID`/`GRADIENT_LINEAR`/`GRADIENT_RADIAL`/`IMAGE`, stop editor, asset picker/upload/mode/scale/offset), `inspector/graphics.ejs` (Boolean ops, Mask toggle, Edit/Convert Vector, anchor type/close/delete), `context-menu.ejs`. **Zero inline `style=` dan zero inline `on*=` attributes.**
- **Client JS Modules**:
  - `apps/web/public/js/editor/imageCache.js` — fetch `/api/assets/:id`, cache loaded/loading/error, re-render on load.
  - `apps/web/public/js/editor/vectorOverlay.js` — overlay SVG untuk anchor points, Bézier handles, preview Pen draft, dan handle gradient di atas canvas.
  - `apps/web/public/js/components/graphicsInspector.js` — controller DI-friendly terpisah agar `inspector.js` (Stage 08/09) tetap aman dari regresi.
  - Integrasi di `state.js`, `viewport.js`, `keyboard.js` (`Escape`/`Enter`/`Delete`), `layersPanel.js`, `sidebar.js`, `contextMenu.js`, `app.js`, dan `editor.css`.

---

## 3. Bugs Caught & Fixed During Verification

1. **`graphicsOperations.js`**: memanggil `historyManager.pushExecuted(composite)` (tidak ada); diperbaiki menjadi `historyManager.record(composite, { coalesce: false })` pada `executeBooleanOperation` dan `convertShapeToVector`, serta melengkapi argumen `documentEngine` pada `createDeleteSubtreeCommand` & `createInsertSubtreeCommand`.
2. **`graphicsInspector.js`**: menyesuaikan panggilan `addGradientStop`/`updateGradientStop`/`removeGradientStop` agar mengirim `current.stops` dan membungkus hasil kembali ke `{ ...current, stops }`, serta `getLinearGradientAngleDeg(primaryFill)`.
3. **`layersPanel.js`**: menyesuaikan iterasi `Map` dari `collectMaskedSiblingIds(nodes)`.
4. **`viewport.js`**: menyelaraskan argumen `deleteVectorAnchor`, `insertVectorAnchorOnEdge`, `moveVectorHandle({ breakMirror })`, dan `distancePointToContourEdge`.

---

## 4. Test Results

- **Stage 13 Test Suites (`19/19 PASS`)**:
  - `tests/stage13-bezier.test.js` (`6/6 PASS`) — Pen draft straight/curved closed & open paths, `Escape` cancel, anchor/handle/type/insert/delete/close + Undo/Redo, invalid rejection, hit-test/bounds/canvas `bezierCurveTo`, JSON & SQLite persistence round-trip.
  - `tests/stage13-boolean.test.js` (`4/4 PASS`) — Union, Subtract (incl. center hole), Intersect, Exclude, 3+ shapes, Ellipse & rotated Rect, invalid/failed source preservation, atomic Undo/Redo & serialization round-trip.
  - `tests/stage13-masking.test.js` (`3/3 PASS`) — `DEC-010` mask runs, clip inside save/restore, hidden mask hides content, hit-test bounds, nested nodes in Frame, mask removal/delete, Undo/Redo, serialization.
  - `tests/stage13-gradient.test.js` (`3/3 PASS`) — Linear & radial creation, multi-stop CRUD, angle math, validation, Canvas `createLinearGradient`/`createRadialGradient`, solid preservation, multi-selection switch, Undo/Redo, serialization.
  - `tests/stage13-image-fill.test.js` (`3/3 PASS`) — Reject raw `storagePath`/`filePath` & traversal `assetId`, `FILL`/`FIT`/`CROP`/`TILE` rects, missing placeholder vs `drawImage`, ownership, `409 ASSET_IN_USE` deletion guard, unreferenced delete success, Undo/Redo & temp DB round-trip.
- **Perubahan Test Lama (Transparan)**:
  - `tests/navigation-toolbar.test.js` (baris 43–51): Ekspektasi `pen` diperbarui dari `placeholder` (`isPlaceholderTool('pen') === true`) menjadi `active` (`isPlaceholderTool('pen') === false`) karena Stage 13 secara resmi mengaktifkan Bézier Pen Tool.
- **Full Regression Suite (`npm test`)**: **`195/195 PASS`**, `0` fail, `0` cancelled, `0` skipped, `24466.618435ms`.
- **Syntax / Build / Lint**:
  - `compile_applet`: **PASS**
  - `lint_applet`: **PASS** (`172 JavaScript modules`)
- **Database Integrity (`npm run db:check`, read-only)**:
  - `healthy: true`, `SQLite 3.54.1`, `WAL`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4` (`0000`–`0003` tidak diubah), `0` invalid JSON.
- **EJS Hygiene Audit**: `CLEAN: zero inline style or on* handlers`.

---

## 5. Risks & Known Limitations

- **Headless Browser**: Tidak tersedia di kontainer; pengujian visual/pointer interaktif harus dikonfirmasi pengguna via Live Preview.
- **Boolean Ops pada Kurva Kompleks**: Kurva Bézier yang terlibat dalam operasi Boolean di-flatten menjadi polyline beresolusi tinggi sebelum planar edge-split sehingga tetap menghasilkan geometri valid, namun dapat meningkatkan jumlah segmen pada kurva besar.
- **Image Asset Scale pada Tile Mode**: `TILE` mengalikan ukuran natural dengan `0.5 * scale` agar default `scale: 1` tampil proporsional pada viewport standar.

---

## 6. Manual Live Preview Checklist (14 Items — Menunggu Konfirmasi Pengguna)

1. Membuat dan mengedit Bézier path dengan Pen Tool (`P`).
2. Menutup path dan mengedit anchor points serta Bézier handles (termasuk tipe `Corner`/`Smooth`/`Symmetric`).
3. Melakukan operasi Boolean **Union** pada 2+ shape/path.
4. Melakukan operasi Boolean **Subtract** pada 2+ shape/path.
5. Melakukan operasi Boolean **Intersect** dan **Exclude**.
6. Membuat dan mengedit **Mask** pada shape/vector.
7. Menguji mask saat node mask atau konten di dalamnya dipindahkan dan diubah ukurannya.
8. Membuat **Linear gradient** dengan beberapa color stops.
9. Membuat **Radial gradient** dan mengubah posisi/warna/opacity stops.
10. Menggunakan **Image fill** pada shape dari asset yang diunggah/dipilih.
11. Menguji mode penempatan **Fill**, **Fit**, dan **Crop** (serta Tile bila diperlukan).
12. Menguji **Undo/Redo** (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`) untuk seluruh fitur utama Stage 13.
13. Menyimpan dokumen, melakukan **reload** browser, dan memastikan seluruh hasil tetap benar dan dapat diedit kembali.
14. Memastikan fitur Stage 00–12 (selection, layers, shapes, text, properties, workspace files, autosave) tetap berjalan normal.

---

## 7. STAGE 13.1 — Pen Tool Draft Lifecycle & Tool-Switch Persistence Fix (`APPROVED`)

### 7.1 Root Cause Investigation
1. **Lokasi penyimpanan draft Pen Tool**: State in-memory closure (`segments`, `closed`, `hoverPoint`, `draggingLastHandle`, `active`) di `createPenDraftSession()` (`packages/editor-core/src/vector/vectorEditSession.js:33–39`), disimpan sebagai `penSession` di `initViewport()` (`apps/web/public/js/editor/viewport.js:175`). Preview dirender lewat `canvasEngine.setDraftNode({ id: '__pen-draft__' })` tanpa membuat node dokumen.
2. **Alur pergantian tool (`V`)**: `initKeyboardShortcuts()` (`apps/web/public/js/core/keyboard.js:169–175`) mencocokkan shortcut `v` → `bus.emit('tool:select', { tool: 'move' })`, memicu `toolbar.js:198–206` dan `viewport.js:1182–1190`.
3. **Penyebab draft hilang**: Handler `bus.on('tool:select', ...)` di `apps/web/public/js/editor/viewport.js:1182–1185` secara **tidak bersyarat memanggil `cancelPenDraft()`** setiap kali `tool !== 'pen' && penSession.isActive()`. `cancelPenDraft()` (`viewport.js:225–231`) menghapus seluruh `segments`, menyetel `active = false`, dan mengosongkan `canvasEngine.setDraftNode(null)`.
4. **Celah lifecycle tambahan yang ikut diperbaiki**:
   - `penSession.commit()` sebelumnya memanggil `reset()` di akhir fungsi (setelah `createNode`, `select`, `recordCreateNode`), berisiko re-entrancy / double-commit.
   - Pergantian halaman (`page:changed`) tidak memfinalisasi draft Pen yang aktif.
   - `autosave.js:commitPendingEditorSession()` hanya memfinalisasi `textEditor`, belum `penDraftApi` yang memiliki geometri valid.
   - Pergantian tool saat gesture `pen-drag` masih berjalan perlu melepas pointer capture/gesture terlebih dahulu sebelum commit.

### 7.2 Changes Applied
- **`packages/editor-core/src/vector/vectorEditSession.js`**:
  - Menambahkan helper `hasValidGeometry()` (`segments.length >= (closed ? 3 : 2)`).
  - Mengubah `commit()` agar menangkap `capturedSegments` + `capturedClosed` dan memanggil `reset()` **sebelum** `documentEngine.createNode()`, `selectionEngine.select()`, dan `recordCreateNode()` (mencegah double-finalization secara re-entrant).
- **`apps/web/public/js/editor/viewport.js`**:
  - Menambahkan `penDraftPageId`, `isFinalizingPenDraft`, dan `releaseActivePenDragGesture()`.
  - Memperbarui `commitPenDraft({ switchToMove = true, pageId = null } = {})` agar aman dipanggil dari dalam `tool:select` maupun `page:changed`, selalu menyinkronkan `overlay.sync()` + `vectorOverlay.sync()`, dan tidak membajak tool tujuan pengguna saat `switchToMove: false`.
  - Mengekspos `hasValidGeometry()` pada `state.penDraftApi`.
  - Mengubah `bus.on('tool:select', ...)` agar **memfinalisasi** draft valid (`hasValidGeometry() === true`) menjadi node `VECTOR` di `index: 0` (`DEC-010`) yang langsung terpilih + tercatat sebagai 1 Undo entry, dan membatalkan hanya draft kosong/1-anchor.
  - Memperbarui `bus.on('page:changed', ...)` agar memfinalisasi draft valid ke **halaman asal** (`penDraftPageId`) sebelum pindah halaman.
- **`apps/web/public/js/core/autosave.js`**:
  - Memperbarui `commitPendingEditorSession()` untuk memfinalisasi draft Pen valid (`switchToMove: false`) sebelum save/flush.

### 7.3 Automated Regression Tests (`tests/stage13-1-pen-tool-lifecycle.test.js`)
Memuat dan mengeksekusi langsung modul produksi `viewport.js` dan `keyboard.js` (via Node ESM loader hook untuk `/packages/*`), `vectorEditSession.js`, `autosave.js`, dan server SQLite terisolasi (`withIsolatedServer`):
- **`5/5 PASS`** (mencakup seluruh 12 skenario: valid draft → `V` persist, langsung terpilih, tool switching berulang, `P` lagi tanpa duplikasi/revival, draft kosong/1-anchor, `Escape` sebelum vs sesudah finalisasi, Undo/Redo, save & reload SQLite terisolasi, mid-drag `pointerdown` → `V` → late `pointerup` tanpa double-commit, `page:changed` commit ke halaman asal, dan `autosave.commitPendingEditorSession`).
- **Total Suite (`npm test`)**: **`200/200 PASS`** (`0` fail, `0` cancelled, `0` skipped, `24747.95ms`).
- **`compile_applet`**: **PASS** | **`lint_applet`**: **PASS** (`173` JS modules).
- **`npm run db:check`**: **`healthy: true`** (`4` migrasi utuh, `0` perubahan skema, `0` pelanggaran FK, `0` JSON tidak valid).

### 7.4 Manual Live Preview Regression Checklist (10 Items — Menunggu Konfirmasi Pengguna)
1. Buat path dengan beberapa anchor menggunakan Pen Tool.
2. Saat path masih terbuka, tekan `V`.
3. Pastikan path tidak hilang dan langsung dapat dipilih.
4. Pindahkan path menggunakan Selection Tool.
5. Kembali ke Pen Tool dan buat path baru.
6. Pastikan path pertama tetap ada dan tidak terduplikasi.
7. Ulangi dengan draft kosong (1 anchor atau belum ada segmen).
8. Ulangi dengan `Escape` sebelum finalisasi.
9. Uji Undo dan Redo.
10. Save, reload halaman, dan pastikan semua path tetap ada serta dapat diedit.

