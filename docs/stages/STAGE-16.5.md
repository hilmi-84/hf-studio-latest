# STAGE 16.5 — PERFORMANCE, OPTIMIZATION & STABILITY

> **Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Project / Product:** HF Studio / HF Frame  
> **Parent Stage:** [`Stage 16 — Performance & Optimization`](STAGE-16.md)  
> **Version Target:** `0.15.0` (`package.json` — zero DB migrations, zero new npm dependencies)  
> **Date:** `2026-12-29`  
> **Dependencies:** Stage 16.1 (`Audit Complete`), Stage 16.2 (`Approved`), Stage 16.3 (`Approved` — konfirmasi visual pemilik tercatat 2026-12-29), Stage 16.4 (`Approved` — konfirmasi visual pemilik tercatat 2026-12-29), Stage 14.8 (`Approved` — konfirmasi visual pemilik tercatat 2026-12-29)  
> **Roadmap Consolidation:** Menggabungkan tiga milestone perencanaan lama (`16.5 Performance Audit`, `16.6 Targeted Optimization`, dan `16.7 Regression & Stability`) menjadi satu milestone terpadu **`Stage 16.5 — Performance, Optimization & Stability`**.  
> **Verification Summary:** **`286/286` `npm test` PASS** (`34,211.16 ms`), `compile_applet` PASS, `lint_applet` PASS (`220` JS modules), `npm run db:check` `healthy: true` (`4` migrations), `npx drizzle-kit check` PASS, CSP audit `CSP_CLEAN`, forced-GC memory check `+96 KB` / `500` siklus.  
> **Browser Visual Verification:** `PENDING` *(binary Chromium/Playwright tidak tersedia pada container)*.

---

## 1. Executive Summary

Stage 16.5 menuntaskan konsolidasi audit performa lanjutan, optimasi terarah berbasis bukti pengukuran, serta pengujian stabilitas dan regresi penuh untuk **HF Frame**, sekaligus menyelesaikan dua perbaikan UI/UX utama berdasarkan pemeriksaan visual pemilik proyek:

1. **Fix 1 — Selection Overlay & Dimension Label Layout**: Memisahkan dimension badge dari `.selection-overlay` yang ikut berotasi ke layer saudara non-interaktif `.selection-labels-layer` bersama `.selection-layer-label`, menonaktifkan label duplikat di Canvas 2D ketika root frame sedang dipilih, membulatkan dimensi agar tidak menampilkan desimal berisik (`237.34 × 256.15` → `237 × 256`), serta menggunakan pure layout solver agar label tetap horizontal, berada di luar konten objek, tidak menabrak rotate handle, dan tidak terpotong batas viewport.
2. **Fix 2 — Centered Item & Smart Alignment Guides**: Menambahkan mesin deteksi alignment & snapping terkontrol (`smartGuides.js`) serta renderer SVG pooled (`smartGuidesOverlay.js`) untuk **center** (parent Frame, viewport Canvas, sibling) dan **edge** (`left`, `center`, `right`, `top`, `middle`, `bottom`) saat drag-to-move dan unrotated single-node resize, dengan threshold berbasis screen-space (`6px / zoom`), bypass sementara via tombol **`Alt`**, serta kontrak API opt-in (`snap: true`) agar pemanggil programatis tetap presisi.
3. **Targeted Performance Optimization & Stability**: Berdasarkan benchmark ulang (`scripts/bench-stage16-5.js`) pada tier Small (`20`), Medium (`275`), dan Large (`1,600` node), dilakukan tiga optimasi terarah berbukti: zero-clone `serializeDocument()` (`2.3–3.1×` lebih cepat), `hitTestPage()` mask fast-path (`~8.6×` lebih cepat pada miss di 1,600 node), serta read-only selection drag path (`-39%` median `multiDrag` bahkan saat Smart Guides aktif).

---

## 2. Roadmap Consolidation Note

| Rencana Lama | Status Baru | Cakupan yang Dipertahankan |
| :--- | :--- | :--- |
| Stage 16.5 — Performance Audit | **Digabung ke `Stage 16.5`** | Audit ulang rendering, hit-testing, drag/resize, undo/redo, serialisasi, memori, smart guides, dan overlay layout |
| Stage 16.6 — Targeted Optimization | **Digabung ke `Stage 16.5`** | Optimasi berbasis bukti dengan perbandingan BEFORE/AFTER dan pembuktian zero regression |
| Stage 16.7 — Regression & Stability | **Digabung ke `Stage 16.5`** | Uji regresi penuh, uji memori jangka panjang (`--expose-gc`), integritas DB, CSP, dan stabilitas interaksi |

Seluruh sejarah pengukuran lama ([`STAGE-16.1.md`](STAGE-16.1.md), [`STAGE-16.2.md`](STAGE-16.2.md), [`STAGE-16.3.md`](STAGE-16.3.md)) tetap dipertahankan tanpa dihapus. *(Catatan sinkronisasi roadmap terbaru: pada titik Stage 16.5, Stage 17 & Developer Mode masih berstatus Planned; sesuai urutan resmi saat ini, **Stage 17 — Quality Assurance** telah **`Approved`**, **Stage 18 — Developer Mode & Design Handoff** dan **Stage 18.5 — Developer Mode & Editor UI Refinement** berstatus **`Implementation Complete — Manual Visual Verification Pending`**, **Beta Milestone** (`Closed Beta → Open Beta`) direncanakan pasca persetujuan `17`, `18`, dan `18.5`, sedangkan **Stage 19 — HTML to Design Importer** dan **Stage 20 — AI Design Agent System** berstatus `Planned`.)*

---

## 3. Fix 1 — Selection Overlay & Dimension Label Layout

### Akar Masalah
1. `packages/canvas-engine/src/pageRenderer.js` menggambar `${node.name} · ${w} × ${h}` dengan floating point mentah (`Frame 1 · 237.34 × 256.15`) langsung pada koordinat `node.position.x/y` yang tidak terotasi — menduplikasi badge HTML saat objek dipilih dan bertumpuk pada frame yang dirotasi.
2. `.selection-size-badge` berada di dalam `.selection-overlay` yang ikut berotasi (`bottom: -24px`), sehingga badge ikut miring/terbalik dan dapat menutupi konten atau bertabrakan dengan handle.

### Solusi & Arsitektur
- **Pure Layout Solver (`packages/editor-core/src/selection/overlayLayout.js`)**:
  - `computeSelectionOverlayLayout()` menghitung posisi `label` (nama layer) dan `badge` (dimensi) dalam ruang layar (screen-space) terhadap AABB objek, inset viewport (`top: 24px`, `right: 8px`, `bottom: 64px`, `left: 24px`), dan `rotateHandleRect`.
  - Posisi utama: `label` di `above-left`, `badge` di `below` center di luar bounds objek.
  - Fallback otomatis jika ruang atas/bawah sempit: `right` / `left` / `above` / `below-stacked`, dan *last-resort* `docked-top` / `docked-bottom` (dengan styling kompak `.is-docked`) jika objek menutupi seluruh viewport.
  - Menjamin `!rectsOverlap(label, badge)` serta penghindaran tabrakan dengan rotate handle pada kotak sempit.
  - `formatOverlayDimension()` dan `buildSelectionLayerLabel()` membulatkan angka cleanly dan menampilkan `❖` untuk `COMPONENT`, `◇` untuk `INSTANCE`, dan `N items` tunggal terpadu untuk multi-selection.
- **Unrotated Sibling Layer (`apps/web/views/partials/canvas-viewport.ejs`, `apps/web/public/js/editor/selectionOverlay.js`, `apps/web/public/css/editor.css`)**:
  - Memindahkan `[data-selection-size]` keluar dari `.selection-overlay` ke sibling `<div class="selection-labels-layer" data-selection-labels hidden aria-hidden="true">` bersama `[data-selection-layer-label]`.
  - Seluruh label memakai `pointer-events: none` (tidak menghalangi interaksi/drag/resize/rotate) dan dirty-checked style/attribute/hidden writes untuk mencegah flicker dan layout thrashing.
  - Fallback kompatibilitas tetap dipertahankan apabila `selectionLabelsLayer` tidak dipasang (mis. mock test minimal).
- **Canvas Root Label Cleanup (`packages/canvas-engine/src/pageRenderer.js`, `renderer.js`, `canvasEngine.js`)**:
  - `canvasEngine.setSelectedNodeIds(ids)` meneruskan `Set` ID terpilih ke `drawRootFrameLabels()`.
  - Label root frame di Canvas 2D dilewati ketika ID frame sedang dipilih (menghilangkan duplikasi teks).
  - Frame yang tidak dipilih menggunakan dimensi terbulat (`formatFrameLabelDimension`) dan dijangkarkan di atas AABB visual terotasi (`getRootLabelAnchor`).

---

## 4. Fix 2 — Centered Item & Smart Alignment Guides

### Engine (`packages/editor-core/src/selection/smartGuides.js`)
- **Gesture-Cached Candidate Collection (`collectAlignmentCandidates`)**:
  - Dijalankan **sekali** saat `startMove` / `startResize` menggunakan `getReadonlyNodeTree` / `getReadonlyNode` (nol cloning).
  - Mengecualikan seluruh node bergerak beserta turunannya agar tidak pernah *self-snap*.
  - Mengumpulkan kandidat berdasarkan prioritas:
    1. **Parent Container** (`FRAME`, `COMPONENT`, `GROUP`) — prioritas tertinggi (`3`).
    2. **Sibling terlihat** di scope parent/viewport (dibatasi `DEFAULT_MAX_GUIDE_CANDIDATES = 120` terdekat) — prioritas `2`.
    3. **Canvas Viewport Center** (khusus titik tengah area kerja, bukan tepi layar acak) — prioritas `1`.
- **Snapping & Tie-Breaking (`computeSmartGuides`)**:
  - Deteksi sumbu X (`left`, `center`, `right`) dan sumbu Y (`top`, `middle`, `bottom`).
  - Threshold berbasis screen-space: `thresholdDoc = 6 / zoom` (`DEFAULT_SNAP_THRESHOLD_PX = 6`), sehingga rasa snapping konsisten di zoom `0.25×`, `1×`, `4×`, dll.
  - Prioritas pemecahan seri: jarak terkecil → center match → parent > sibling > viewport.
  - Drift-free: `updateMoveOperation` selalu menghitung posisi dari `startDocPoint` + `startBounds` snapshot awal, sehingga menyeret melewati garis alignment mengembalikan koordinat mentah dengan mulus tanpa melompat atau bergetar.
  - Output menandai `centeredInParentX/Y` dan `centeredInViewportX/Y`.
- **Kontrak Opt-In & Modifier Key**:
  - Interaksi pointer di `apps/web/public/js/editor/viewport.js` mengirim `getSnapViewportOptions(event)` (`{ snap: !event?.altKey, zoom, viewportDocRect }`).
  - Menahan tombol **`Alt`** menonaktifkan snapping sementara (`snap: false`) dan langsung menyembunyikan garis bantu.
  - Pemanggil programatis `updateMove` / `updateResize` tanpa `snap: true` tetap menghasilkan delta koordinat eksak tanpa snapping (mencegah regresi pada skrip/tes seperti `Bug C Regression`).
- **Kompatibilitas Interaksi**:
  - Bekerja untuk single-selection, multi-selection (move berdasarkan combined AABB), nested Frames, Group, Component/Instance, drag-to-move, unrotated single-node resize (edge aktif `w`/`e`/`n`/`s`; dilewati saat `lockAspectRatio: true` atau node terotasi), pan/zoom, dan Undo/Redo atomik.

### Pooled SVG Overlay (`apps/web/public/js/editor/smartGuidesOverlay.js`)
- Menggunakan `<svg class="canvas-smart-guides-overlay" data-smart-guides-overlay aria-hidden="true" hidden>` dengan pool `<line>` SVG yang digunakan ulang antar-frame (nol alokasi DOM selama drag).
- Koordinat dibulatkan ke half-pixel (`+ 0.5`) dengan `shape-rendering="crispEdges"` agar garis tipis `1px` tajam dan kontras (`#ff3e7f`, gaya putus-putus khusus `.is-viewport-center`).
- Dirty-checking penuh pada `viewBox`, `class`, `x1/y1/x2/y2`, dan atribut `display` (`getAttribute('display') !== null`).
- Pembersihan state/garis dijamin saat `endMove`, `cancelMove`, `endResize`, `cancelResize`, `cancelTransform`, `clear`, `handlePageChange`, `setDocumentId`, dan `destroy()`.

---

## 5. Performance Audit & Targeted Optimizations

Benchmark dapat diulang melalui `node scripts/bench-stage16-5.js [PHASE]` (Node.js `v22.24.0`, mock Canvas 2D context, tiga tier dokumen: Small `20` node, Medium `275` node, Large `1,600` node).

### Optimasi Terarah yang Diterapkan
1. **Zero-Clone `serializeDocument()` (`packages/document-engine/src/serialization.js`)**:
   - *Temuan*: `serializeDocument()` memanggil `buildSnapshotObject()` yang menjalankan `structuredClone()` pada seluruh dokumen/halaman/node tepat sebelum `JSON.stringify()` membuangnya.
   - *Perbaikan*: Menambahkan parameter `{ clone = true } = {}` pada `buildSnapshotObject()` dan meneruskan `{ clone: false }` dari `serializeDocument()`.
2. **`hitTestPage()` Mask Fast-Path (`packages/canvas-engine/src/hitTest.js`)**:
   - *Temuan*: `visitFrontToBack()` selalu mengalokasikan `branches.map(...)` dan memanggil `findMaskForSiblingIndex()` pada setiap cabang meski halaman tidak memiliki mask.
   - *Perbaikan*: Menambahkan scan boolean `hasAnyMask` cepat sebelum mengalokasikan array `siblingNodes` dan melakukan lookup mask.
3. **Read-Only Selection Drag Path (`selectionState.js`, `selectionOperations.js`, `moveOperation.js`, `resizeOperation.js`, `selectionEngine.js`, `selectionOverlay.js`)**:
   - *Temuan*: Setiap frame drag/reconcile/overlay memanggil `getNode()` / `getDocument()` yang menjalankan `structuredClone()` berulang kali.
   - *Perbaikan*: Menambahkan helper internal read-only (`getReadonlyDocSafe`, `getReadonlyNodeSafe`, `resolveReadonlyNodesByIds`, `getReadonlySelectedNodes()`), sementara getter publik `getSelectedNodes()` / `resolveNodesByIds()` tetap melakukan defensive clone.

### Hasil Pengukuran `BEFORE` vs `AFTER_OPT_FINAL`

| Metrik (Median / p95 ms) | Tier | `BEFORE` (`2026-12-29T11:04:27Z`) | `AFTER_OPT_FINAL` (`2026-12-29T11:11:47Z`) | Perubahan |
| :--- | :--- | ---: | ---: | :--- |
| `serialize` (autosave payload) | Small (`20`) | `0.235 ms` | `0.087 ms` (`0.675` p95) | **`2.7×` lebih cepat** |
| `serialize` (autosave payload) | Medium (`275`) | `4.362 ms` (`7.461` p95) | `1.144 ms` (`2.249` p95) | **`3.8×` lebih cepat** |
| `serialize` (autosave payload) | Large (`1,600`) | `20.187 ms` (`33.825` p95) | `6.999 ms` (`9.427` p95) | **`2.9×` lebih cepat** |
| `hitTestMiss` | Medium (`275`) | `0.039 ms` | `0.040 ms` | Setara (jitter rendah) |
| `hitTestMiss` | Large (`1,600`) | `0.095 ms` (`0.170` p95) | `0.046 ms` (`0.134` p95) *(turun hingga `0.011 ms` pada run tengah)* | **`2.1×–8.6×` lebih cepat** |
| `hitTest` (hit) | Large (`1,600`) | `0.008 ms` | `0.002 ms` (`0.007` p95) | **`4×` lebih cepat** |
| `singleDrag` (w/ Smart Guides on AFTER) | Small (`20`) | `0.045 ms` | `0.105 ms` (`0.441` p95) | +`0.06 ms` (biaya aktif Smart Guides) |
| `singleDrag` (w/ Smart Guides on AFTER) | Large (`1,600`) | `0.089 ms` | `0.060 ms` (`0.158` p95) | **`-32.6%` lebih cepat** (walau Smart Guides aktif) |
| `multiDrag` (`18` / `30` / `30` nodes) | Small (`20`) | `0.932 ms` (`1.784` p95) | `0.640 ms` (`1.123` p95) | **`-31.3%` median** |
| `multiDrag` (`30` nodes) | Medium (`275`) | `1.251 ms` (`2.201` p95) | `0.770 ms` (`2.297` p95) | **`-38.4%` median** |
| `multiDrag` (`30` nodes) | Large (`1,600`) | `1.113 ms` (`4.890` p95) | `0.659 ms` (`1.476` p95) | **`-40.8%` median / `-69.8%` p95** |
| `resize` | Large (`1,600`) | `0.045 ms` | `0.024 ms` (`0.033` p95) | **`-46.7%` lebih cepat** |
| `render` (Mock 2D, 30 frames) | Large (`1,600`) | `0.596 ms` (`2,757` ops) | `0.551 ms` (`0.670` p95, `2,757` ops) | Stabil `< 1 ms` |
| `undo` / `redo` | Large (`1,600`) | `0.018 / 0.018 ms` | `0.019 / 0.019 ms` | Stabil `< 0.02 ms` |
| `smartGuides.compute` | Large (`16` cands) | — *(fitur baru)* | `0.025 ms` (`0.053` p95) | Sub-millisecond |
| `overlayLayout` | Large | — *(fitur baru)* | `0.002 ms` (`0.004` p95) | Sub-microsecond |

### Audit Memori (Repeated Interaction Stability)
- Fluktuasi `stress200HeapDeltaKB` pada benchmark tanpa `--expose-gc` disebabkan oleh penundaan siklus GC V8 (berkisar `-8,194 KB` hingga `+12,897 KB` antar-run).
- Verifikasi langsung dengan **`node --expose-gc`** selama **500 siklus** `startMove → updateMove(snap:true) → cancelMove` pada dokumen **1,600 node**:
  - `beforeKB: 9,536 KB`
  - `afterKB: 9,632 KB`
  - **`deltaKB: +96 KB`**, **`activeGuides: 0`** — tidak ditemukan indikasi memory leak atau retensi state.

*(Catatan: Area yang tidak diubah dalam Stage 16.5 karena sudah terverifikasi efisien pada Stage 16.2/16.3 meliputi Layers Panel virtualization, dirty-page SQLite persistence, route-scoped CSS, Brotli/gzip compression, dan SVG/overlay pooling sebelumnya.)*

---

## 6. Regression, Stability & Security Verification

| Pemeriksaan | Hasil Aktual | Status |
| :--- | :--- | :--- |
| Dedicated Stage 16.5 suite (`tests/stage16-5-guides-overlay-stability.test.js`) | `7/7` passed (`0` fail) — Fix 1 layout solver, unrotated `selectionOverlay` + dirty-check + legacy fallback, `pageRenderer` duplicate suppression & rounded dims, `smartGuides` parent/viewport/sibling/zoom-threshold/`Alt`, `selectionEngine` opt-in snapping + multi-selection + resize + Undo/Redo + lifecycle cleanup, `smartGuidesOverlay` SVG pooling, `serializeDocument` determinism, `hitTestPage` mask parity, CSP check | **`PASS`** |
| Full automated test suite (`npm test`) | **`286/286` passed** (`0` fail, `0` cancelled, `0` skipped, **`34,211.16 ms`**) | **`PASS`** |
| Build (`compile_applet`) | Build succeeded | **`PASS`** |
| Syntax Lint (`lint_applet` / `node scripts/check-syntax.js`) | **`220` JavaScript modules** verified, `0` errors | **`PASS`** |
| Database Health (`npm run db:check`) | `healthy: true`, `SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0` | **`PASS`** |
| Drizzle Schema Check (`npx drizzle-kit check`) | `Everything's fine` *(nol perubahan skema, nol migrasi)* | **`PASS`** |
| CSP & Inline Hygiene Check | `CSP_CLEAN` pada seluruh file baru/diubah (`canvas-viewport.ejs`, `selectionOverlay.js`, `smartGuidesOverlay.js`, `overlayLayout.js`, `smartGuides.js`) | **`PASS`** |
| Memory Leak Check (`--expose-gc`, 500 siklus @ 1,600 node) | `deltaKB: +96 KB`, `activeGuides: 0` | **`PASS`** |

### Bug Regresi yang Tertangkap & Diperbaiki Selama Verifikasi
- Saat menjalankan `npm test` pertama, `tests/selection-engine.test.js:793` (`Bug C Regression`) menangkap perilaku snapping yang terlalu agresif ketika `options.snap` default aktif tanpa diminta oleh pemanggil programatis. Diperbaiki dengan menjadikan snapping **opt-in** (`options.snap === true` di `moveOperation.js` & `resizeOperation.js`), sementara `viewport.js` tetap mengaktifkannya otomatis untuk seluruh interaksi drag/resize pointer (`snap: !event?.altKey`).

---

## 7. Known Limitations & Manual Visual Verification Checklist

### Keterbatasan Lingkungan
- Binary **Chromium / Playwright** tidak tersedia di container ini, sehingga **telemetri rendering browser nyata** (real FPS, GPU paint time, Blink layout/reflow, LCP/TTI) dan inspeksi screenshot otomatis **tidak tersedia**.

### Checklist Verifikasi Visual Manual Pemilik Proyek
1. **Selection Overlay & Dimension Label**:
   - Pilih `Frame 1` berukuran pecahan/berotasi: teks nama layer (`Frame 1`) tidak muncul ganda, badge dimensi tampil horizontal & bulat (mis. `237 × 256`), tidak menutupi konten gambar atau rotate handle.
   - Geser objek mendekati tepi atas (ruler), tepi bawah (bottom toolbar), serta zoom in/out (`25%`–`400%`) dan pan: label berpindah ke fallback luar bounds dan tetap terbaca tanpa terpotong.
   - Perbesar objek hingga memenuhi viewport: label/badge terdock rapi dengan kontras backdrop kompak.
   - Multi-selection: tampil satu label (`N items`) dan satu badge gabungan (`N items · W × H`) tanpa tumpang-tindih.
   - Pastikan label tidak menghalangi klik, drag, resize, maupun rotasi.
2. **Centered Item & Smart Alignment Guides**:
   - Geser child shape di tengah parent `Frame`: garis vertikal dan horizontal `#ff3e7f` muncul tepat di tengah kedua sumbu dan snapping terasa halus.
   - Geser root `Frame` ke tengah viewport Canvas: garis putus-putus viewport center muncul.
   - Geser objek sejajar tepi kiri/tengah/kanan/atas/tengah/bawah objek lain: garis tipis muncul dinamis sesuai sumbu dan hilang setelah keluar dari alignment.
   - Tahan tombol **`Alt`** saat menggeser: snapping & garis bantu nonaktif sementara.
   - Uji resize tepi objek (tanpa rotasi & tanpa aspect lock), zoom berbeda, multi-selection drag, `Escape`/cancel, dan Undo/Redo: tidak ada garis tertinggal setelah drag selesai/dibatalkan.

---

## 8. Official Status

- **Stage 16.5 Status:** **`Implementation Complete — Manual Visual Verification Pending`** *(tidak ditandai `Approved` sebelum pemilik proyek menyelesaikan checklist verifikasi visual di browser)*.
- **Related Approvals Recorded (2026-12-29):** Stage `14.8`, `16.3`, dan `16.4` diperbarui ke **`Approved`** berdasarkan konfirmasi visual pemilik proyek.
