# STAGE 14 — COMPONENT SYSTEM

> **Status:** `READY FOR REVIEW`  
> **Version:** `0.14.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Stage sebelumnya:** Stage 13 & Stage 13.1 (`APPROVED`)  
> **Patch / Refinement:** Lihat [STAGE-14-1.md](./STAGE-14-1.md) (*Component Lifecycle Bug Fix & Figma-Aligned Layers / Inspector UI*, `READY FOR REVIEW`)  
> **Stage berikutnya:** Stage 15 (`Planned — belum dimulai`)  
> **Live Preview:** `MANUAL VERIFICATION REQUIRED` (menunggu konfirmasi pengguna — *headless browser* tidak tersedia di kontainer)

---

## 1. Pre-Implementation Audit Summary

Sebelum mengubah source code, audit dilakukan terhadap seluruh lapisan aplikasi:

- **Document Engine & Node Structure**: Node menyimpan `id`, `documentId`, `pageId`, `type`, `parentId`, `childIds`, `position`, `size`, `rotation`, `opacity`, `visible`, `locked`, `fills`, `strokes`, `effects`, `metadata`, `text`, dan `vectorPath` dengan `DOCUMENT_SCHEMA_VERSION = 1` dan aturan stacking **`DEC-010` revised** (`index 0` = frontmost/topmost).
- **Canvas Engine & Selection**: Rendering berjalan rekursif melalui `renderPageTree()` → `renderNodeBranch()` → `renderSiblingBranchesWithMasks()` tanpa mutasi store. `hitTestPage()` menelusuri `0 → length - 1`.
- **Database Schema & Persistence**: Dokumen disimpan di SQLite tabel `documents` + `pages.nodes_json` (`4` migrasi Drizzle `0000`–`0003`, `healthy: true`, `integrityOk: true`). `COMPONENT` dan `INSTANCE` dapat disimpan penuh di `pages.nodes_json` **tanpa migrasi SQLite baru** dan **tanpa memecahkan backward compatibility** dokumen Stage 00–13.1.
- **Risiko Utama yang Diidentifikasi & Dimigasi**:
  1. *Circular component references*: dicegah pada `createNode`, `updateNode`, `reparentNode`, `createInstanceFromComponent`, `validateComponentReferences`, serta runtime guard `visitedComponentIds` di `resolveInstanceTreeInStore()`.
  2. *Duplikasi data Main Component pada tiap Instance*: dicegah melalui model **Reference + Overrides + Virtual Resolution** (`INSTANCE` menyimpan `componentId` + `overrides` compact dengan `childIds: []`).
  3. *Kehilangan override nested instances atau tabrakan ID antar nested instance*: diatasi dengan kunci path berpemisah slash `nestedInstanceId/leafId` serta prioritas merge *outermost instance wins*.
  4. *Penghapusan Main Component yang masih dipakai*: diamankan lewat `deleteComponentSafely({ mode: 'reject' | 'detach' })` serta konfirmasi inline pada Inspector.
  5. *Clone dokumen & referensi image asset*: `projectService.js` menggunakan *2-pass cross-page cloning* untuk meremap `componentId` dan `overrides.nodes`, sementara `assetService.js` memindai fill override via `collectComponentOverrideAssetIds()` untuk proteksi `409 ASSET_IN_USE`.

---

## 2. Component Data Model (`DEC-025`)

- **Main Component (`NODE_TYPES.COMPONENT`)**:
  - `type: 'COMPONENT'`, `isContainer: true`, `componentId: 'cmp_...'` (stabil & unik per dokumen), `componentMeta: { description, properties }`, serta `childIds` hierarki normal.
- **Component Instance (`NODE_TYPES.INSTANCE`)**:
  - `type: 'INSTANCE'`, `isContainer: false`, `childIds: []` (tidak menduplikasi salinan tree Main Component di JSON/DB).
  - `componentId: 'cmp_...'` (merujuk ke Main Component dalam dokumen yang sama).
  - `overrides: { root: { ... }, nodes: { [overridePath]: { ... } } }`.
  - Resolusi visual dilakukan secara murni (*pure virtual expansion*) lewat `resolveInstanceTreeInStore()` (translasi delta posisi agar instance tetap terjangkar bila Main dipindahkan, preservasi `DEC-010`, pendukung nested instance & override berlapis).

---

## 3. Deliverables Implemented

### 3.1 Document Engine (`packages/document-engine/src/`)
- **`components.js`** *(baru)* — helper `generateComponentId`, `isComponentNode`, `isInstanceNode`, `normalizeOverrides`, `normalizeComponentMeta`, `remapOverrideNodePaths`, `listComponentsInStore`, `findMainComponentByIdInStore`, `findEnclosingComponentInStore`, `findInstancesOfComponentInStore`, `wouldCreateComponentCycleInStore`, `applyOverridePatchToNode`, `resolveInstanceTreeInStore`, `flattenResolvedInstanceChildren`, `collectComponentOverrideAssetIds`, serta `validateComponentReferences` (DFS cycle detector & referent validation).
- **`constants.js`, `validation.js`, `serialization.js`, `engine.js`, `index.js`**:
  - Registrasi `NODE_TYPES.COMPONENT` dan `NODE_TYPES.INSTANCE`.
  - Validasi anti-circular & keunikan `componentId` di `createNode`, `updateNode`, `reparentNode`, dan `validateStoreDocument`.
  - `duplicatePage()` / `duplicateNode()` menghasilkan `componentId` baru pada duplikasi Main Component; `cloneDocument()` melakukan remapping `componentId` dan `overrides.nodes` lintas halaman.

### 3.2 Editor Core & History (`packages/editor-core/src/`)
- **`components/componentOperations.js`** *(baru)* — `createComponentFromSelection` (in-place untuk single `FRAME`/`GROUP`/`SECTION`; wrap container untuk single shape/text/vector atau multi-selection mempertahankan urutan `DEC-010`), `createInstanceFromComponent`, `setInstanceOverride`, `resetInstanceOverride` (per-key / per-path / reset all), `detachInstance` (materialisasi menjadi `FRAME` independen ber-ID baru), `updateComponentMeta`, `deleteComponentSafely` (`reject` vs atomik `detach`-semua-lalu-hapus termasuk nested instance), `buildComponentSummaryList`, `countInstanceOverrides`.
- **History Engine (`historyConstants.js`, `historySnapshots.js`)** — Command `CREATE_COMPONENT`, `CREATE_INSTANCE`, `UPDATE_COMPONENT_OVERRIDE`, `RESET_COMPONENT_OVERRIDE`, `DETACH_INSTANCE`, `DELETE_COMPONENT`; snapshot & patch field menyertakan `componentId`, `componentMeta`, dan `overrides`.
- **Properties & Transform Integration (`properties/propertyOperations.js`, `selection/{resizeOperation,rotateOperation}.js`)** — Inspector properti membaca tampilan efektif Instance melalui `resolveInstanceTree()` dan menulis perubahan non-posisi (`w`, `h`, `rotation`, `opacity`, `fillColor`, `fillOpacity`, `strokeColor`, `strokeWidth`, `strokeVisible`, `cornerRadius`, `clipContent`) ke `overrides.root` tanpa merusak Main Component.

### 3.3 Canvas Engine (`packages/canvas-engine/src/`)
- **`constants.js`, `shapeRenderer.js`, `nodeRenderer.js`, `pageRenderer.js`, `renderer.js`, `hitTest.js`, `thumbnailRenderer.js`**:
  - `expandTreeInstances()` memperluas cabang virtual Instance tanpa memutasi store, lengkap dengan dukungan `clipContent`, masking `DEC-010`, dan rendering fallback aman bila Main Component hilang.
  - Label root kanvas UI3 Dark dengan aksen ungu `#9747FF`: `❖` untuk Main Component dan `◇` untuk Instance.
  - `hitTestPage()` menelusuri anak virtual Instance dan mengembalikan node `INSTANCE` pemiliknya.
  - `renderSnapshotThumbnail()` memperluas Instance sebelum menghitung bounds dan merender thumbnail.

### 3.4 Server Persistence & Clone (`apps/server/src/services/`)
- **`projectService.js`** — `cloneProjectRecord()` diperbarui menjadi 2-pass cross-page clone agar seluruh `componentId` dan `overrides.nodes` ter-remap konsisten pada project duplicate / template.
- **`assetService.js`** — `deleteUserAsset()` turut memeriksa `collectComponentOverrideAssetIds()` sehingga image asset yang hanya dipakai di dalam Instance fill override terlindungi dengan `HTTP 409 ASSET_IN_USE`.

### 3.5 Editor UI (HF Fig UI3 Dark Design System — CSP Clean)
- **`apps/web/views/partials/inspector/component.ejs`** *(baru)* — Create component, Main Component info/description/insert instance/inline safe delete bar, Instance identity/Go to main component/Detach instance/Reset all overrides/editor override root & inner layer/chip reset per properti.
- **`apps/web/public/js/components/componentInspector.js`** *(baru, DI-friendly tanpa impor `/packages/`)* — sinkronisasi section `Components` pada Left Sidebar (navigasi ke Main & insert `+`) dan Right Inspector `Component`.
- **`left-sidebar.ejs`, `right-inspector.ejs`, `context-menu.ejs`, `svg-sprite.ejs`, `webRoutes.js`, `contextMenu.js`, `layersPanel.js`, `keyboard.js` (`Ctrl/Cmd+Alt+K` Create Component, `Ctrl/Cmd+Alt+B` Detach Instance), `viewport.js` (`component:navigate`), `state.js`, `app.js`, `editor.css`** (plus pemulihan lengkap style editor UI3 Dark & `#9747FF` accent).

---

## 4. Test & Verification Results

- **Stage 14 Automated Suite (`tests/stage14-components.test.js`, `9/9 PASS`)**:
  1. Create Component (single shape wrap, container in-place, multi-selection `DEC-010` order, meta update).
  2. Component Instance (model referensi compact `childIds: []`, sinkronisasi properti/hierarchy Main → Instance, posisi Instance tetap terjangkar saat Main dipindahkan).
  3. Instance overrides (`root` & inner layer, property panel routing, preserving overrides saat Main berubah, reset per-key / per-path / reset all, Main tetap utuh).
  4. Detach Instance (materialisasi `FRAME` independen, mempertahankan overrides & hierarki, terputus dari perubahan Main berikutnya).
  5. Nested Components & Circular Reference Rejection (sinkronisasi multi-level, non-colliding sibling overrides, prioritas outer override, penolakan self-cycle & indirect cycle pada `createInstanceFromComponent`, `createNode`, `reparentNode`, dan deserialisasi JSON).
  6. Safe Component Deletion (`mode: 'reject'` → `COMPONENT_IN_USE`; `mode: 'detach'` → atomik detach standalone + nested instances lalu hapus Main dalam 1 Undo command).
  7. Atomic Undo/Redo seluruh operasi Component (`Create`, `Instance`, `Override`, `Reset`, `Detach`, `Safe Delete`, `Nested`).
  8. Canvas Engine rendering spy (`❖` / `◇` & anak virtual), `DEC-010` hit-testing returning real `INSTANCE`, & `renderSnapshotThumbnail` bounds.
  9. JSON round-trip, `cloneDocument` cross-page remapping, dan integrasi server DB SQLite & storage terisolasi via `withIsolatedServer` (`SSR`, save/reload, `409 ASSET_IN_USE` pada fill override, `409 REVISION_CONFLICT`, dan API `duplicate`).
- **Full Regression Suite (`npm test`)**: **`209/209 PASS`** (`0` fail, `0` cancelled, `0` skipped, `26816.76ms`).
- **Syntax / Build / Lint**:
  - `compile_applet`: **PASS**
  - `lint_applet`: **PASS** (`177 JavaScript modules` verified)
- **Database Integrity (`npm run db:check`, read-only)**:
  - `healthy: true`, `SQLite 3.54.1`, `WAL`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4` (`0000`–`0003` utuh), `0` invalid JSON.
- **EJS Hygiene Audit**: `ZERO_CSP_VIOLATIONS` (nol `style=` dan nol `on*=` inline).

---

## 5. Risks & Known Limitations

- **Headless Browser**: Tidak tersedia di kontainer; pengujian pointer/keyboard interaktif secara visual memerlukan verifikasi manual pada Live Preview.
- **Override Geometry Non-Position Root**: Posisi (`x`, `y`) Instance selalu independen milik Instance di kanvas, sedangkan override root mencakup properti visual, ukuran (`size`), rotasi (`rotation`), teks, opacity, corner radius, fill/stroke, dan clipping; reorder manual anak di dalam Instance dibatasi oleh struktur Main Component agar sinkronisasi deterministik tetap terjaga (untuk struktur bebas, gunakan **Detach Instance**).
- **Variant Sets & Multi-Document Component Libraries**: Belum diimplementasikan (di luar cakupan Stage 14; akan dipertimbangkan pada roadmap library lanjut bila disetujui).

---

## 6. Manual Live Preview Checklist (Menunggu Konfirmasi Pengguna)

1. Pilih 1 atau beberapa shape/frame, buat Main Component lewat Context Menu, Inspector, atau `Ctrl/Cmd+Alt+K`.
2. Pastikan Main Component tampil dengan ikon/label ungu (`❖`) di Layers, panel kiri `Components`, dan kanvas.
3. Sisipkan beberapa Component Instance (`+` di panel Components, `Insert instance` di Inspector, atau Context Menu).
4. Edit warna, ukuran, teks, atau tambah/susun ulang child di Main Component dan pastikan seluruh Instance tersinkronisasi real-time.
5. Ubah override pada sebuah Instance (Fill/Opacity di Inspector atau nama/teks/warna inner layer di section Component) dan pastikan Main Component tidak berubah.
6. Edit kembali Main Component pada properti lain yang tidak di-override dan pastikan override valid pada Instance tetap bertahan.
7. Reset individual override chip atau klik `Reset all` untuk memulihkan tampilan Instance sesuai Main Component.
8. Klik `Go to main` dari Instance dan pastikan viewport berpindah halaman/pusat kamera memilih Main Component.
9. Uji `Detach instance` (`Ctrl/Cmd+Alt+B`) dan pastikan node menjadi Frame normal yang tidak lagi mengikuti perubahan Main Component.
10. Uji Component bersarang (Component di dalam Component) dan uji penghapusan Main Component yang masih memiliki Instance (`Detach & Delete` aman) serta Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`) lalu simpan + reload halaman.
