# STAGE 16.6 — ALIGNMENT GUIDES & PRECISE KEYBOARD NUDGING

> **Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Project / Product:** HF Studio / HF Frame  
> **Parent Stage:** [`Stage 16 — Performance & Optimization`](STAGE-16.md)  
> **Version Target:** `0.15.0` (`package.json` — zero DB migrations, zero new npm dependencies)  
> **Date:** `2026-12-29`  
> **Dependencies:** [`Stage 16.5 — Performance, Optimization & Stability`](STAGE-16.5.md) (`Implementation Complete — Manual Visual Verification Pending`)  
> **Roadmap Clarification:** Milestone `16.6 Targeted Optimization` dari rencana lama telah digabungkan ke [`Stage 16.5`](STAGE-16.5.md). Dokumen ini adalah milestone baru **`Stage 16.6 — Alignment Guides & Precise Keyboard Nudging`**.  
> **Verification Summary:** **`6/6` Stage 16.6 tests PASS**, full **`npm test` `292/292` PASS** (`34,033.08 ms`), `compile_applet` PASS, `lint_applet` PASS (**`221` JS modules**), `npm run db:check` `healthy: true` (`4` migrations), `npx drizzle-kit check` PASS (`Everything's fine`), CSP audit `CSP_CLEAN`.  
> **Browser Visual Verification:** `PENDING` *(binary Chromium/Playwright tidak tersedia pada container)*.

---

## 1. Executive Summary

Stage 16.6 menyempurnakan sistem **Smart Alignment Guides** dari Stage 16.5 sekaligus memperketat keandalan **1 px Keyboard Arrow Nudging** dengan isolasi fokus antarmuka penuh:

1. **Feature A — Improved Smart Alignment Guides**:
   - Deteksi center/edge (`left`, `center`, `right`, `top`, `middle`, `bottom`), center parent Frame, dan center Canvas viewport yang selalu membentang melewati titik alignment sebenarnya (termasuk ketika child digeser melewati tepi parent Frame).
   - **Deduplikasi berbasis `axis + posisi koordinat`** (`Map` O(1)): menghilangkan garis ganda/bertumpuk ketika parent center, viewport center, sibling center, dan sibling edge jatuh pada koordinat yang sama; menggabungkan rentang `[from, to]`, menjaga prioritas sumber (`parent > sibling > viewport`), mempertahankan penanda `isViewportCenter`, dan mencatat `matchCount`.
   - **Stabilitas tie-breaking**: toleransi seri berskala screen-space (`Math.max(0.05, 0.1 / zoom)`) serta tie-breaker deterministik berdasarkan `candidateId` sehingga snapping tidak pernah berkedip atau berubah akibat urutan array kandidat.
   - **Pembedaan visual jelas**: kelas sumbu `.is-axis-x` (garis vertikal `#ff3e7f`), `.is-axis-y` (garis horizontal `#ff7849`), `.is-center` (`stroke-width: 1.5`), dan `.is-viewport-center` (`#c084fc`, dashed `4 3`), tetap mempertahankan SVG `<line>` pooling, half-pixel `crispEdges`, `pointer-events: none`, dan pembersihan penuh pada `end`, `cancel`, `Escape`, `page:changed`, perubahan seleksi, serta `nudge`.
2. **Feature B — Precise 1 px Keyboard Nudging & Focus Isolation**:
   - Mempertahankan pergeseran eksak **1 document pixel** per arrow key (`Shift+Arrow` = `10px`), bebas ketergantungan zoom (`25%`–`400%`), bebas interferensi snapping Smart Guides, mendukung single/multi-selection, nested container (transform descendant sekali tanpa double-move), dan melewati locked node/subtree.
   - Menutup celah isolasi fokus di `apps/web/public/js/core/keyboard.js`: menambahkan penjagaan `event.defaultPrevented`, `state.isSpacePanning`, `selectionEngine.isTransforming()`, navigasi kontrol ARIA (`dialog`, `alertdialog`, `menu`, `menubar`, `menuitem`, `listbox`, `option`, `combobox`, `tablist`, `tab`, `tree`, `treeitem`, `radiogroup`, `radio`, `slider`, `spinbutton`, `separator`, `toolbar`, serta popup `aria-expanded="true"`), dan deteksi overlay modal/menu terbuka yang memeriksa visibilitas ancestor (menghindari false-positive dari inner `role="dialog"` di dalam backdrop `share-dialog` yang `hidden`).
   - Optimasi jalur read-only pada `collectTransformTargetIds()` dan `nudgeSelectedNodes()` di `selectionOperations.js` (mengganti `getNode()` dengan `getReadonlyNode()`).

---

## 2. Smart Alignment Guides Architecture & Enhancements

| File | Perubahan Stage 16.6 |
| :--- | :--- |
| `packages/editor-core/src/selection/smartGuides.js` | `pickBestAxisSnap()` memakai `tieEpsilon = Math.max(0.05, 0.1 / safeZoom)` + tie-breaker deterministik `candidateId`. `buildGuidesForAxis()` beralih ke `Map` O(1), deduplikasi ketat `${axis}\|${Math.round(cVal * 10)}`, memperluas rentang garis parent/viewport agar selalu mencakup objek bergerak, dan melakukan merge deterministik untuk `isCenter`, `isViewportCenter`, `source`, `candidateId`, serta `matchCount`. |
| `apps/web/public/js/editor/smartGuidesOverlay.js` | Menambahkan kelas sumbu `.is-axis-x` / `.is-axis-y` dan atribut dirty-checked `data-guide-match` & `data-guide-center`; mempertahankan `.is-center` & `.is-viewport-center`, pool `<line>`, dan half-pixel snapping. |
| `apps/web/public/css/editor.css` | Styling tegas dan kontras rendah-ganggu pada canvas gelap `#3A3A3A`: vertikal `#ff3e7f`, horizontal `#ff7849`, center `stroke-width: 1.5` (`#ff5c96`/`#ff9466`), viewport center `#c084fc` dashed `4 3`, tetap `vector-effect: non-scaling-stroke` dan `pointer-events: none`. |
| `packages/editor-core/src/selection/selectionEngine.js` | Mengosongkan `activeGuides = []` (dan menyertakan `{ guides: [] }` pada emit) di `select`, `selectMultiple`, `replace`, `add`, `remove`, `toggle`, dan `nudge` agar tidak pernah ada guide basi di `getActiveGuides()`. |

### Kompatibilitas Snapping Stage 16.5 (Dipertahankan)
- Threshold tetap berbasis screen-space (`DEFAULT_SNAP_THRESHOLD_PX = 6`, `thresholdDoc = 6 / zoom`).
- Menahan tombol **`Alt`** menonaktifkan snapping dan menyembunyikan garis bantu (`snap: !event?.altKey`).
- Pemanggil programatis tanpa `options.snap === true` tetap presisi tanpa snapping.

---

## 3. Arrow Key Nudging & Undo/Redo Grouping

| File | Perubahan Stage 16.6 |
| :--- | :--- |
| `apps/web/public/js/core/keyboard.js` | Menambahkan `ARROW_NAV_ROLES`, `ARROW_NAV_SELECTOR`, `OPEN_OVERLAY_SELECTOR`, `isElementVisible()` (berjalan ke ancestor memeriksa `hidden` dan `aria-hidden="true"`), `isArrowNavigationTarget()`, dan `hasOpenOverlayUI()`. Memblokir arrow nudge bila `event.defaultPrevented`, `state.isSpacePanning`, `selectionEngine.isTransforming()`, fokus pada typing/ARIA widget, atau modal/menu popup sedang terbuka. |
| `packages/editor-core/src/selection/selectionOperations.js` | Memakai `getReadonlyNodeSafe()` pada `collectTransformTargetIds()` dan `nudgeSelectedNodes()` untuk menghilangkan `structuredClone()` berulang pada multi-selection drag dan nudge. |

### Aturan Seleksi, Hierarchy & Locked Object
- **Single selection**: bergeser tepat `±1` document pixel (`Shift+Arrow`: `±10`).
- **Multiple selection**: seluruh root terpilih dan turunan tidak terkunci bergerak dengan delta identik; jarak relatif dan `DEC-010` stacking order terjaga.
- **Nested selection**: `collectTransformTargetIds()` mendeduplikasi ID sehingga anak dari container terpilih ikut berpindah **tepat sekali** tanpa *double-move*, mempertahankan `parentId`.
- **Locked object**: node dengan `locked: true` (beserta sub-tree di bawah container terkunci) dilewati oleh `collectTransformTargetIds()` dan `nudgeSelectedNodes()`. Pada seleksi campuran, hanya node yang tidak terkunci yang berpindah.
- **Zero snapping pada nudge**: `nudge()` tidak memanggil `computeSmartGuides()` dan selalu membersihkan `activeGuides`. Drag berikutnya membaca posisi terbaru dari `documentEngine`.

### Kebijakan Undo/Redo Grouping (Preservasi Stage 10)
- `selectionEngine.nudge()` mempertahankan kontrak Stage 10 (`coalesceKey: 'nudge:' + movedKey`, `DEFAULT_NUDGE_COALESCE_MS = 400`) yang sudah diverifikasi oleh `tests/history-engine.test.js`.
- Tekanan panah berurutan dalam jendela `400ms` digabung menjadi **1 entri Undo**; jeda `> 400ms` memulai grup baru; kembali ke koordinat awal dalam jendela `400ms` membatalkan entri no-op (`undoCount` kembali `0`).
- **Catatan desain**: `coalesceKey` sengaja tidak dipecah per arah agar fitur *return-to-origin cancellation* (`nudge(+12)` lalu `nudge(-12)` dalam `400ms`) dari Stage 10 tetap utuh tanpa regresi.

---

## 4. Benchmark Comparison (`Stage 16.5 AFTER_OPT_FINAL` vs `Stage 16.6`)

Diukur pada container yang sama (`node scripts/bench-stage16-5.js STAGE16_6`, Node.js `v22.24.0`, mock Canvas 2D, dokumen **Large `1,600` node**):

| Metrik (Median / p95 ms) | Stage 16.5 `AFTER_OPT_FINAL` | Stage 16.6 `STAGE16_6` | Perubahan |
| :--- | ---: | ---: | :--- |
| `smartGuides.compute` | `0.025 ms` (`0.053` p95) | **`0.019 ms`** (`0.027` p95) | Lebih cepat (`Map` O(1) dedupe) |
| `singleDrag` (Large `1,600`) | `0.060 ms` (`0.158` p95) | **`0.049 ms`** (`0.075` p95) | Lebih cepat (read-only lookup) |
| `multiDrag` (Large `1,600`, `30` nodes) | `0.659 ms` (`1.476` p95) | **`0.646 ms`** (`2.525` p95) | Median stabil/sedikit lebih cepat |
| `hitTestMiss` (Large `1,600`) | `0.046 ms` (`0.134` p95) | **`0.011 ms`** (`0.025` p95) | Stabil & cepat |
| `render` (Large `1,600`, Mock 2D) | `0.551 ms` (`0.670` p95) | **`0.487 ms`** (`0.655` p95) | Stabil `< 1 ms` |
| `overlayLayout` (Large) | `0.002 ms` (`0.004` p95) | **`0.002 ms`** (`0.003` p95) | Stabil |

*(Seluruh angka benchmark historis Stage 16.1–16.5 tetap tersimpan tanpa diubah.)*

---

## 5. Automated Tests & Verification Evidence

### Suite Baru (`tests/stage16-6-alignment-nudging.test.js`) — `6/6 PASS`
1. Deteksi center horizontal, center vertikal, edge kiri/kanan/atas/bawah, center parent Frame (termasuk rentang melewati tepi parent), dan center Canvas viewport.
2. Kolaps beberapa referensi bertumpuk pada koordinat sama menjadi 1 garis non-duplikat dengan prioritas konsisten & `isViewportCenter`/`matchCount`, konsistensi threshold zoom `25%`–`400%`, tie-breaking independen urutan, dan bypass `Alt`.
3. Overlay SVG pooling dengan kelas `.is-axis-x` / `.is-axis-y` / `.is-center` / `.is-viewport-center`, atribut `data-guide-match`, dan cleanup pada `nudge`, `select`, `cancelMove`, `endMove`, serta `handlePageChange`.
4. Arrow key nudging tepat `1px` pada zoom `0.25×`–`4×`, bebas snapping (`401` bukan `400`), multi-selection delta identik, nested container tanpa double-move, locked child tetap diam, serta no-op saat seleksi kosong.
5. Isolasi fokus penuh: `input`, `textarea`, `select`, `contenteditable`, inline rename, `textEditor`, `menuitem`, `tab`, `treeitem`, `option`, `slider`, `separator`, popup `aria-expanded="true"`, `defaultPrevented`, menu popup terbuka, `isSpacePanning`, active transform, serta regression guard bahwa inner `role="dialog"` di dalam backdrop `share-dialog` yang `hidden` **tidak** memblokir nudge.
6. Undo/Redo grouping (`400ms` coalesce, timeout grup baru, undo/redo akurat), akurasi drag pasca-nudge, serialisasi/deserialisasi dokumen, dan verifikasi CSS kelas sumbu.

### Verifikasi Penuh
- **`tests/stage16-5-guides-overlay-stability.test.js`**: Diperbarui 2 assertion string kelas CSS (`smart-guide-line is-axis-x is-center` dan `smart-guide-line is-axis-y is-viewport-center`) untuk mencerminkan kelas sumbu Stage 16.6.
- **`npm run db:check`**: `healthy: true`, `SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`.
- **`npx drizzle-kit check`**: `Everything's fine` *(nol perubahan skema, nol migrasi)*.
- **CSP & Inline Hygiene Audit**: `CSP_CLEAN` pada EJS dan JS yang diubah.
- **`compile_applet`**: `Build succeeded`.
- **`lint_applet` (`node scripts/check-syntax.js`)**: **`221` JavaScript modules** verified, `0` errors.
- **Full `npm test`**: **`292/292` PASS** (`0` fail, `0` cancelled, `0` skipped, **`34,033.08 ms`**) setelah penyesuaian 2 assertion Stage 16.5.

---

## 6. Known Limitations & Manual Visual Verification Checklist

### Keterbatasan Lingkungan
- Binary **Chromium / Playwright** tidak tersedia di container ini, sehingga **verifikasi visual browser otomatis belum dilakukan**.

### Checklist Verifikasi Visual Manual Pemilik Proyek
1. Geser objek hingga center horizontal sejajar dengan objek lain (garis vertikal `#ff5c96` `1.5px` muncul tepat di tengah).
2. Geser objek hingga center vertikal sejajar (garis horizontal `#ff9466` `1.5px` muncul tepat di tengah).
3. Uji alignment pada edge kiri, kanan, atas, dan bawah (garis tipis `1px`: vertikal `#ff3e7f`, horizontal `#ff7849`).
4. Uji center alignment terhadap parent Frame (garis membentang rapi dari parent melewati objek meski digeser keluar tepi).
5. Uji center alignment terhadap Canvas viewport (garis ungu `#c084fc` putus-putus `4 3`).
6. Uji beberapa objek referensi yang memiliki garis alignment sama (hanya 1 garis gabungan tanpa tumpang-tindih).
7. Uji zoom `25%`, `50%`, `100%`, `200%`, dan `400%`.
8. Tahan **`Alt`** dan pastikan snapping serta guides nonaktif sementara.
9. Pilih objek dan tekan setiap arrow key; pastikan pergeseran tepat `1 px` (dan `Shift+Arrow` = `10 px`).
10. Uji multi-selection (seluruh objek bergerak serentak dengan jarak relatif tetap).
11. Uji nested Frame dan locked objects (anak bergerak sekali, objek terkunci diam).
12. Uji arrow keys ketika sedang mengetik di inline rename, inline text editor, dan saat dropdown/menu/dialog terbuka.
13. Uji Undo/Redo setelah beberapa kali nudge berurutan maupun setelah jeda.
14. Reload dokumen dan pastikan posisi tetap tersimpan via SQLite.
15. Pastikan tidak ada garis bantu tertinggal setelah interaksi selesai, dibatalkan, `Escape`, pindah page, atau ganti seleksi.

---

## 7. Official Status

- **Stage 16.6 Status:** **`Implementation Complete — Manual Visual Verification Pending`** *(tidak diubah ke `Approved` tanpa konfirmasi visual eksplisit dari pemilik proyek)*.
- **Follow-up Fix:** [`Stage 16.6.1 — Smart Alignment Guides Visibility & Rendering Fix`](STAGE-16.6.1.md) memperbaiki bug atribut `hidden` pada `SVGSVGElement` (`removeAttribute('hidden')` / `setAttribute('hidden', '')`), traversal sibling kedalaman >= 3, presisi `viewBox`/`preserveAspectRatio="none"`, re-sync `syncAllOverlays()`, dan `?rev=16.6.1` (**`296/296` tests PASS**, `222` JS modules).
- **Stage 17 Dependency:** Pada penyelesaian Stage 16.6 dependency dicatat sebagai `Stage 00–16.6`; sesuai sinkronisasi roadmap terbaru, dependency Stage 17 diperbarui ke **`Stage 00–16.7`** dan **Stage 17 — Quality Assurance** kini berstatus **`Approved`** (lihat [`STAGE-17.md`](STAGE-17.md)).
