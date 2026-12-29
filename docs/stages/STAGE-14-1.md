# STAGE 14.1 — COMPONENT LIFECYCLE BUG FIX & FIGMA-ALIGNED LAYERS / INSPECTOR UI

> **Status:** `READY FOR REVIEW`  
> **Version:** `0.14.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Stage sebelumnya:** Stage 13 & Stage 13.1 (`APPROVED`), Stage 14 (`READY FOR REVIEW`)  
> **Stage berikutnya:** Stage 15 (`Planned — belum dimulai`)  
> **Live Preview:** `MANUAL VERIFICATION REQUIRED` (menunggu konfirmasi pengguna — *headless browser* tidak tersedia di kontainer)

---

## 1. Root Cause Audit (`Serialize error` on Main Component Deletion & History Ordering)

Audit penuh terhadap alur Layers delete → `historySnapshots` → `documentEngine.deleteNode()` → `validateComponentReferences()` → `serializeDocument()` mengidentifikasi **4 akar masalah nyata**:

1. **Dangling Instance Destruction on Layer Delete (`layersPanel.js` & `editor-core`)**:
   - Penghapusan Main Component atau container/Frame yang membungkus Main Component melalui panel Layers (`layer:delete` / tombol `Del` / Context Menu) langsung memanggil `deleteSubtree()` tanpa memeriksa `findInstancesOfComponentInStore()`.
   - Akibatnya Main Component terhapus sementara Instance miliknya (di halaman yang sama, halaman lain, atau bersarang di dalam Component lain) tetap berada di store dengan `componentId` rusak sehingga memicu kegagalan di `validateComponentReferences()` (`INSTANCE references missing component`) → **`Serialize error`**.
2. **Orphan Override Path Validation & Cleanup (`components.js` + `componentOperations.js`)**:
   - Menghapus child node di dalam Main Component meninggalkan key usang di `overrides.nodes[nodeId]` milik Instance yang masih hidup. `validateComponentReferences()` diperketat lewat `isValidOverridePathInStore()` dan penghapusan child Main Component otomatis memangkas key usang secara atomik dalam satu transaksi History.
3. **Undo/Redo Restoration Ordering on Co-Deleted Instance + Main Component (`historySnapshots.js`)**:
   - Ketika `Instance` (misalnya berada di `index 0`) dan `Main Component` dihapus bersama-sama, `restoreSubtreeSnapshots()` melakukan restorasi berurutan sesuai array; `INSTANCE` tercipta sebelum `COMPONENT` miliknya tersedia dan langsung ditolak `createNode()` (`Missing referenced component`).
   - Diperbaiki dengan algoritma restorasi **2-pass** pada `restoreSubtreeSnapshots()`: pass pertama menunda semua node `INSTANCE` yang target Main-nya belum ada di store (`deferredInstances`), pass kedua menyisipkan kembali berurutan sesuai `targetIndex` setelah seluruh Main Component selesai dipulihkan.
4. **Inconsistent Inspector / Sidebar / Modal UX vs Figma Patterns**:
   - Panel kiri sebelumnya memiliki section terpisah `Components` (`data-components-list`), panel kanan menampilkan `Component` & `Page Background` sekaligus atau tanpa konteks seleksi, dan konfirmasi hapus memakai inline `.comp-confirm-bar`.
   - Diperbaiki mengikuti konvensi Figma UI3 Dark agar Components & Instances hidup terpadu di **Layers** + Inspector kanan bersifat kontektual penuh.

---

## 2. Deliverables Implemented

### 2.1 Safe Atomic Deletion, Pruning & Serialization Integrity
- **`packages/document-engine/src/components.js` & `index.js`**:
  - Menambahkan `isValidOverridePathInStore(store, documentId, mainComponentNode, pathKey)` (termasuk validasi multi-segmen `nestedInstanceId/innerId`).
  - Memperketat `validateComponentReferences()` agar menolak setiap key di `overrides.nodes` yang menunjuk path anak yang tidak lagi ada di Main Component.
- **`packages/editor-core/src/history/historySnapshots.js`**:
  - Pemulihan 2-pass pada `restoreSubtreeSnapshots()` agar Undo penghapusan bersamaan `INSTANCE` + `COMPONENT` tidak pernah gagal walau `INSTANCE` berada di indeks lebih awal.
- **`packages/editor-core/src/components/componentOperations.js` & `index.js`**:
  - Menambahkan **`inspectLayerDeletionImpact({ documentEngine, documentId, nodeIds })`** untuk menghitung seluruh Main Component yang akan terhapus (termasuk yang bersarang di dalam container yang dipilih) beserta Instance eksternal yang terdampak lintas halaman.
  - Menambahkan **`deleteLayersSafely({ documentEngine, documentId, nodeIds, mode, historyManager, selectionEngine })`** dengan perilaku atomik + rollback otomatis (`executedCommands.undo()` + `deletedSnapshotsInProgress` restore) bila terjadi kegagalan di tengah operasi:
    - Hapus **Instance saja**: menghapus Instance target beserta override-nya, Main Component dan Instance lain utuh, Undo mengembalikan Instance beserta override.
    - Hapus **Main Component tanpa Instance**: hapus bersih tanpa `Serialize error`, Undo mengembalikan utuh.
    - Hapus **Main Component yang memiliki Instance eksternal** (atau container yang membungkusnya):
      - `mode: 'reject'` → melempar `ComponentOperationError('COMPONENT_IN_USE')` tanpa mutasi apa pun.
      - `mode: 'detach'` → atomik mematerialisasi seluruh Instance eksternal (lintas halaman & nested instance) menjadi node independen (`FRAME`, mempertahankan tampilan, ukuran, posisi, hierarchy, nested content, dan overrides), memangkas override usang bila menghapus inner child Main Component, lalu menghapus target node dalam satu command History.
  - Memperbarui **`deleteComponentSafely()`** agar mendelegasikan secara atomik ke `deleteLayersSafely()`.

### 2.2 UI3 Dark Modal Konfirmasi (`Detach Instances & Delete` / `Cancel`)
- **`apps/web/views/components/modal.ejs` & `apps/web/public/js/components/modal.js`**:
  - Menambahkan tombol `Cancel` dan `Confirm` (`.hf-fig-btn--danger` / `.hf-fig-btn--primary`), dukungan callback `onConfirm`/`onCancel` via `bus.emit('modal:confirm', ...)`, dan perilaku konsisten `Cancel` pada `Escape`, klik backdrop, maupun tombol `×`.
- **`apps/web/public/js/components/layersPanel.js`, `componentInspector.js`, `sidebar.js`, `app.js`**:
  - Penghapusan Main Component atau container berisi Main Component yang masih dipakai tidak pernah menghapus diam-diam: muncul modal UI3 Dark dengan **hanya dua aksi**: **`Detach Instances & Delete`** dan **`Cancel`**.
  - `sidebar.js` turut mendengarkan event `page:changed` eksternal agar `Go to main` lintas halaman langsung memperbarui daftar Pages & tree Layers.

### 2.3 Figma-Aligned Layers, Inspector & Context Menu
- **Left Sidebar (`apps/web/views/partials/left-sidebar.ejs`, `layersPanel.js`, `editor.css`)**:
  - Menghapus total section terpisah `.sidebar-components-section` (`data-components-list`).
  - Left Sidebar kini hanya berisi **Pages** + **Layers** terpadu. Main Component (`#ico-component`, `.is-component-node`) dan Instance (`#ico-instance`, `.is-instance-node`) menyatu langsung di hierarki tree Layers dengan aksen ungu `#9747FF` (termasuk saat SSR reload).
- **Right Inspector (`apps/web/views/components/panel-section.ejs`, `right-inspector.ejs`, `inspector/component.ejs`, `inspector.js`, `componentInspector.js`)**:
  - **Tanpa seleksi (`0` node)**: hanya menampilkan `Page Background`; seluruh section seleksi dan section `Component` tersembunyi.
  - **Objek normal / multi-seleksi**: section `Component` tersembunyi; header seleksi di atas `Position` menampilkan tombol ikon ringkas `Create component` (`[data-action="comp-create-header"]`).
  - **Single `COMPONENT` / `INSTANCE`**: menampilkan ikon ungu (`#ico-component` / `#ico-instance`) pada header seleksi serta membuka `[data-section-id="component"]` tepat di bawah `Position` dengan aksi kontekstual, label chip override yang mudah dibaca (`Label.text ×`, `Root.opacity ×`), dan Safe Delete via modal terpadu (menghapus `.comp-confirm-bar` & `[data-comp-empty-note]`).
- **Context Menu (`apps/web/views/components/context-menu.ejs`, `contextMenu.js`)**:
  - Menyembunyikan aksi Component/Instance yang tidak relevan terhadap tipe objek yang diklik kanan, serta menonaktifkan `Reset overrides` ketika jumlah override = `0`.

---

## 3. Test & Verification Results

- **Stage 14.1 Automated Suite (`tests/stage14-1-component-lifecycle.test.js`, `5` suite / `18` skenario terverifikasi)**:
  1. Delete single Instance (Main & sibling utuh, Undo mengembalikan Instance + overrides).
  2. Delete unused Main Component (bersih tanpa `Serialize error`, Undo mengembalikan utuh).
  3. Regression guard `Serialize error`: `mode: 'reject'` memblokir penghapusan Main Component yang masih memiliki Instance tanpa mutasi.
  4. `Detach Instances & Delete` lintas halaman & multi-instance (mempertahankan visual, ukuran, warna, posisi, nested content, dan overrides).
  5. Cancel / Esc pada modal konfirmasi tidak mengubah dokumen sedikit pun.
  6. Container/Frame yang membungkus Main Component ikut terdeteksi oleh `inspectLayerDeletionImpact()`.
  7. Co-delete Instance + Main Component dalam satu seleksi tidak memicu detach paksa dan Undo 2-pass memulihkan keduanya dengan bersih.
  8. Penghapusan Nested Component mematerialisasi inner Instance menjadi `FRAME` di dalam outer Component & memangkas nested override path.
  9. Penghapusan child di Main Component memangkas `overrides.nodes` usang & `validateComponentReferences()` menolak orphaned path pada deserialisasi.
  10. Simulasi crash di tengah `Detach & Delete` memicu rollback atomik 100% mengembalikan state dokumen & lulus `serializeDocument()`.
  11. DOM integration modal `Detach Instances & Delete` / `Cancel`, unified Layers tree (tanpa `data-components-list`), Right Inspector kontektual, & Context Menu parity.
  12. Isolated SQLite DB save/reload + SSR unified Layers (`is-component-node` / `is-instance-node`) + Undo & reload setelah `Detach Instances & Delete`.
- **Stage 14 Test Adjustment (`tests/stage14-components.test.js:944`)**:
  - Menyesuaikan satu assertion UI DOM yang sebelumnya memeriksa `data-components-list` agar memverifikasi unified `data-layers-tree` sesuai spesifikasi Stage 14.1.
- **Full Regression Suite (`npm test`)**: **`214/214 PASS`** (`0` fail, `0` cancelled, `0` skipped, `25741.00ms`).
- **Build & Lint**:
  - `compile_applet`: **PASS**
  - `lint_applet`: **PASS** (`178` JavaScript modules verified)
- **Database, Storage & Security Checks**:
  - `npx drizzle-kit check`: **PASS** (zero schema/migration changes needed)
  - `npm run db:check`: `healthy: true`, `SQLite 3.54.1`, `WAL`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4` (`0000`–`0003` utuh), `0` invalid JSON.
  - `npm run db:storage-audit`: `healthy: true`, `0` orphans/dangling/missing/invalid.
  - **EJS Hygiene Audit**: `ZERO_CSP_VIOLATIONS` (`0` inline `style=`, `0` inline `on*=`).

---

## 4. Known Limitations

- **Headless Browser**: Tidak tersedia di kontainer; pengujian pointer/keyboard/modal secara visual di browser memerlukan verifikasi manual pada Live Preview.
- **Stage Boundaries**: Stage 14 & Stage 14.1 berstatus `READY FOR REVIEW`; Stage 15 (*Prototyping*) belum dimulai.
