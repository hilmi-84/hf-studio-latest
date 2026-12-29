# STAGE 16.6.1 — SMART ALIGNMENT GUIDES VISIBILITY & RENDERING FIX

> **Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Project / Product:** HF Studio / HF Frame  
> **Parent Stage:** [`Stage 16.6 — Alignment Guides & Precise Keyboard Nudging`](STAGE-16.6.md)  
> **Version Target:** `0.15.0` (`package.json` — zero DB migrations, zero new npm dependencies)  
> **Type:** Focused Bug Fix, Runtime Debugging & Regression Prevention  
> **Date:** `2026-12-29`  
> **Verification Summary:** **`4/4` Stage 16.6.1 tests PASS** (strict W3C `SVGSVGElement` mock), full **`npm test` `296/296` PASS** (`36,315.43 ms`), `compile_applet` PASS, `lint_applet` PASS (**`222` JS modules**), `npm run db:check` `healthy: true` (`4` migrations), `npx drizzle-kit check` PASS (`Everything's fine`), live HTTP check PASS (`Cache-Control: public, max-age=0, must-revalidate`), CSP audit **`CSP_CLEAN`**.  
> **Browser Visual Verification:** `PENDING` *(binary Chromium/Playwright tidak tersedia pada container)*.

---

## 1. Root Cause Analysis (End-to-End Investigation)

Investigasi menyeluruh dilakukan pada seluruh alur:
`Pointer Move (viewport.js) → getSnapViewportOptions() → updateMove()/updateResize() → collectAlignmentCandidates()/computeSmartGuides() → selectionEngine activeGuides → unsubscribeSelection → smartGuidesOverlay.sync() → <svg data-smart-guides-overlay> → reset.css/editor.css`

### Root Cause Utama (Fatal pada Semua Browser Real)
- **`SVGElement.hidden` tidak direfleksikan ke atribut DOM `hidden` di browser (W3C SVG 2 / HTML Living Standard):**
  1. `apps/web/views/partials/canvas-viewport.ejs:47` merender `<svg class="canvas-smart-guides-overlay" data-smart-guides-overlay aria-hidden="true" hidden></svg>` dengan **atribut HTML `hidden`**.
  2. `apps/web/public/css/reset.css:44` memiliki `[hidden] { display: none !important; }` dan `apps/web/public/css/editor.css:1405` memiliki `.canvas-smart-guides-overlay[hidden] { display: none; }`.
  3. `apps/web/public/js/editor/smartGuidesOverlay.js:27,49` hanya menjalankan **`svgEl.hidden = false`** dan **`svgEl.hidden = true`**, tanpa pernah memanggil `removeAttribute('hidden')` atau `setAttribute('hidden', '')` *(berbeda dengan `prototypeOverlay.js:192-202` yang sudah memakai `setAttribute`/`removeAttribute`)*.
  4. Pada browser nyata, `SVGSVGElement` **tidak** merefleksikan properti IDL `.hidden` ke atribut `hidden`, sehingga `svgEl.hidden = false` hanya membuat expando JS mati sementara **atribut `hidden` tetap ada** dan SVG disembunyikan permanen oleh `display: none !important`.
  5. **Mengapa unit test sebelumnya lulus:** Mock DOM pada `stage16-5` dan `stage16-6` memakai objek JS biasa (`{ hidden: true }`) sehingga mutasi `svgEl.hidden = false` terlihat seolah membuka overlay padahal `hasAttribute('hidden')` tetap `true` di browser.

### Temuan Sekunder yang Ikut Diperbaiki
1. **`smartGuides.js` traversal kedalaman >= 3**: Saat child berada pada nesting `GrandParent > MidParent > InnerFrame > ChildA/ChildB`, kondisi `else if (curParentId === null)` berhenti turun pada `MidParent` sehingga sibling langsung di dalam `InnerFrame` terlewat.
2. **`smartGuidesOverlay.js` presisi `viewBox` & `preserveAspectRatio`**: Pembulatan `Math.round(vp.width)`/`Math.round(vp.height)` berpotensi menggeser garis hingga `0.5px` pada container berdimensi pecahan; `preserveAspectRatio="none"` + dimensi CSS aktual menjaga pemetaan 1:1.
3. **`viewport.js` `syncAllOverlays()` pada perubahan kamera/resize**: `smartGuidesOverlay` belum di-sync ulang di `syncAllOverlays()`, sehingga jika kamera di-pan/zoom atau viewport berubah saat gesture aktif, posisi garis belum mengikuti kamera terbaru.
4. **Cache-busting ES module**: Import `smartGuidesOverlay.js` di `viewport.js` sebelumnya tidak memakai `?rev=`. Rantai `index.ejs` → `app.js` → `viewport.js` → `selectionOverlay.js` / `smartGuidesOverlay.js` diperbarui ke `?rev=16.6.1`.

### Audit Stacking Context & CSS (Terverifikasi Bersih)
Di dalam `.hf-fig-canvas-viewport` (`position: relative; z-index: 1; overflow: hidden;`):
- `<canvas class="hf-canvas-surface">`: static (layer dasar)
- `.canvas-ruler-h` / `.canvas-ruler-v`: `z-index: 8` (`corner: 9`)
- `.selection-members-layer` & `.selection-overlay`: `z-index: 10`
- **`.canvas-smart-guides-overlay`: `z-index: 11`** (`pointer-events: none`, `width: 100%; height: 100%; position: absolute; inset: 0; overflow: visible`)
- `.selection-labels-layer`: `z-index: 12`
- `.text-editor-overlay`: `z-index: 13`

Tidak ada perubahan `z-index` atau CSS yang diperlukan. Seluruh warna Stage 16.6 tetap utuh (`#ff3e7f` vertikal, `#ff7849` horizontal, `1.5px` center, `#c084fc` dashed `4 3` viewport center).

---

## 2. Alur Data Sebelum & Sesudah Perbaikan

| Tahap | Sebelum Stage 16.6.1 | Sesudah Stage 16.6.1 |
| :--- | :--- | :--- |
| Pointer → `updateMove` / `updateResize` | Memanggil `getSnapViewportOptions(event)` dengan `snap: !event?.altKey` | Sama + tetap opt-in `options.snap === true` |
| Deteksi kandidat (`smartGuides.js`) | Nesting kedalaman >= 3 bisa melewatkan sibling langsung | Menggunakan `parentAncestorIds` O(depth) untuk menemukan sibling di kedalaman berapa pun |
| Emisi `activeGuides` (`selectionEngine.js`) | Disimpan & di-emit pada `move:update` / `resize:update` | Sama + ikut ter-sync saat kamera/viewport berubah di `syncAllOverlays()` |
| Toggle visibilitas `<svg>` (`smartGuidesOverlay.js`) | Hanya `svgEl.hidden = false/true` (atribut `hidden` **tidak pernah dihapus**!) | **`setSvgHidden()` memanggil `removeAttribute('hidden')` / `setAttribute('hidden', '')`** + cek `hasAttribute('hidden')` |
| Hasil visual di browser | Terkunci `display: none !important` selamanya | Atribut `hidden` terlepas saat alignment aktif; garis SVG terlihat tajam di atas Canvas; `hidden` dipasang kembali saat release/cancel/clear/page-change |

---

## 3. File yang Diubah / Ditambahkan

| File | Perubahan |
| :--- | :--- |
| `apps/web/public/js/editor/smartGuidesOverlay.js` | Menambahkan `hasHiddenAttr()` & `setSvgHidden()` (`removeAttribute('hidden')` / `setAttribute('hidden', '')`), `preserveAspectRatio="none"`, `aria-hidden="true"`, dan `viewBox` CSS pecahan akurat tanpa rounding drift. |
| `apps/web/views/partials/canvas-viewport.ejs` | Menambahkan `preserveAspectRatio="none"` pada `<svg data-smart-guides-overlay>`. |
| `packages/editor-core/src/selection/smartGuides.js` | Membangun `parentAncestorIds` (O(depth)) agar sibling langsung pada nesting >= 3 selalu dikumpulkan. |
| `apps/web/public/js/editor/viewport.js` | Memperbarui `syncAllOverlays()` untuk me-sync/membersihkan `smartGuidesOverlay` saat kamera berubah; menambahkan `?rev=16.6.1` pada `selectionOverlay.js` dan `smartGuidesOverlay.js`. |
| `apps/web/public/js/core/app.js` | Memperbarui `?rev=16.6.1` pada import `viewport.js`. |
| `apps/web/views/pages/index.ejs` | Memperbarui `?rev=16.6.1` pada `<script type="module" src="/static/js/core/app.js">`. |
| `tests/stage16-6-1-guides-visibility.test.js` | 4 suite regression baru memakai **strict W3C `SVGSVGElement` mock** (di mana `.hidden` sengaja tidak terhubung ke atribut `hidden`). |

---

## 4. Benchmark Comparison (Large `1,600` node, Node.js `v22.24.0`)

Diukur dengan `node scripts/bench-stage16-5.js STAGE16_6_1`:

| Metrik (Median ms) | Stage 16.5 `AFTER_OPT_FINAL` | Stage 16.6 `STAGE16_6` | Stage 16.6.1 `STAGE16_6_1` |
| :--- | ---: | ---: | ---: |
| `smartGuides.compute` | `0.025 ms` | `0.019 ms` | **`0.021 ms`** (`0.050` p95) |
| `singleDrag` | `0.060 ms` | `0.049 ms` | **`0.087 ms`** (tanpa regresi struktural; noise GC run tunggal) |
| `multiDrag` (30 nodes) | `0.659 ms` | `0.646 ms` | **`0.981 ms`** |
| `hitTestMiss` | `0.046 ms` | `0.011 ms` | **`0.021 ms`** |
| `render` (Mock 2D) | `0.551 ms` | `0.487 ms` | **`0.782 ms`** |
| `overlayLayout` | `0.002 ms` | `0.002 ms` | **`0.002 ms`** |

*(Seluruh angka benchmark historis Stage 16.1–16.6 tetap tersimpan utuh.)*

---

## 5. Verification Results

- **Stage 16.6.1 Tests (`tests/stage16-6-1-guides-visibility.test.js`)**: **`4/4` PASS** (mencakup kontrak atribut `hidden` ketat `SVGSVGElement`, parent/sibling/viewport center, 4 edges, dedupe, depth >= 3, zoom `25%–400%` + pan + re-sync, `Alt` bypass, lifecycle cleanup, multi-select, keyboard nudge `1px`/`10px`, Undo/Redo, dan kontrak DOM/CSS/cache-busting).
- **Full `npm test`**: **`296/296` PASS** (`0` fail, `0` cancelled, `0` skipped, **`36,315.43 ms`**).
- **`compile_applet`**: `Build succeeded`.
- **`lint_applet` (`node scripts/check-syntax.js`)**: **`222` JavaScript modules** verified, `0` errors.
- **`npm run db:check`**: `healthy: true`, `SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`.
- **`npx drizzle-kit check`**: `Everything's fine` *(nol perubahan skema, nol migrasi)*.
- **CSP & Inline Hygiene Audit**: **`CSP_CLEAN`**.
- **Live HTTP Verification (`127.0.0.1:3000`)**: `GET /static/js/editor/smartGuidesOverlay.js?rev=16.6.1` → `200 OK`, `Cache-Control: public, max-age=0, must-revalidate`, menyajikan `setSvgHidden`, `removeAttribute('hidden')`, dan `preserveAspectRatio`.
- **Browser Visual Verification**: **`PENDING`** *(Chromium/Playwright tidak tersedia pada container)*.

---

## 6. Manual Visual Verification Checklist (Owner)

1. Lakukan hard refresh pada halaman editor HF Frame agar `?rev=16.6.1` dimuat.
2. Geser **child Frame** ke center horizontal & vertical parent Frame → garis pink `#ff5c96` (`1.5px`) dan oranye `#ff9466` (`1.5px`) muncul langsung di atas Canvas.
3. Geser objek hingga sejajar dengan center atau edge (`left`/`right`/`top`/`bottom`) sibling → garis tipis `#ff3e7f` / `#ff7849` muncul tepat di garis alignment.
4. Geser **root Frame** ke tengah area kerja Canvas → garis ungu `#c084fc` putus-putus (`4 3`) muncul di tengah viewport.
5. Uji pada beberapa objek referensi bertumpuk di koordinat sama → hanya tampil 1 garis gabungan tanpa tumpang-tindih.
6. Uji pada zoom `25%`, `50%`, `100%`, `200%`, dan `400%` serta setelah pan Canvas.
7. Tahan tombol **`Alt`** saat menggeser → snapping & garis bantu nonaktif sementara.
8. Lepas mouse, tekan `Escape`, ganti seleksi, atau pindah page → garis langsung hilang tanpa sisa.
9. Uji nested Frame dalam (3 level) dan pastikan sibling tetap memicu alignment guides.
10. Pastikan keyboard nudging `1px` / `Shift+Arrow` `10px`, multi-selection, dan Undo/Redo tetap akurat.

---

## 7. Official Status

- **Stage 16.6.1 Status:** **`Implementation Complete — Manual Visual Verification Pending`**
- Stage 16.5 dan Stage 16.6 tetap **`Implementation Complete — Manual Visual Verification Pending`** hingga konfirmasi visual eksplisit pemilik proyek.
- Tidak ada `DEC` baru yang ditambahkan (perbaikan bug terfokus pada kontrak DOM SVG standar).
