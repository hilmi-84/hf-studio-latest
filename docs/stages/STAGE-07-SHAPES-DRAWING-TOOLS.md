# Stage 07 — Shapes & Drawing Tools

- **Stage**: `STAGE 07 — SHAPES & DRAWING TOOLS`
- **Status**: `Ready for Review` *(menunggu persetujuan pengguna sebelum Stage 08)*
- **Tanggal**: `2026-12-27`
- **Versi**: `0.8.0`
- **Stage Sebelumnya**: `STAGE 06 — LAYERS PANEL` (`Approved`), `STAGE 06.5 — WORKSPACE PANEL SYSTEM & BOTTOM TOOLBAR IMPROVEMENT` (`Approved`, termasuk relokasi tombol collapse sejajar header `File` dan popup floating saat collapsed)
- **Runtime Aktif**: `Node.js v22.24.0` (`npm 10.9.9`, `better-sqlite3 13.2.0`)
- **Pending Runtime Migration**: **`Node.js v26.15.1 LTS`** — **BLOCKED** oleh platform Google AI Studio (user `uid=1000(appuser)`, `/usr/local/bin` dan `/usr/local/nodejs` read-only, tanpa `sudo`, tanpa `nvm`/`fnm`/`volta`/`n`/`asdf`). `engines.node`, `.nvmrc`, dan `.node-version` tidak diubah dan tidak mengklaim migrasi Node 26 selesai.

---

## 1. Tujuan
Mengaktifkan alat pembuatan bentuk dan container interaktif pada kanvas HF Fig menggunakan arsitektur murni tanpa framework frontend, terintegrasi penuh dengan **Document Engine**, **Canvas Engine**, **Selection Engine**, **Layers Panel**, **Right Inspector**, **Bottom Toolbar**, dan **Keyboard Shortcuts**.

## 2. Ruang Lingkup yang Diimplementasikan
1. **Rectangle (`R`)** — box shape `RECTANGLE` dengan fill solid `#D9D9D9` dan `cornerRadius: 0`.
2. **Ellipse (`O`)** — shape `ELLIPSE` dengan fill solid `#D9D9D9`.
3. **Line (`L`)** — segment `LINE` dengan stroke `#E6E6E6` width `2` dan penyimpanan arah asli via `metadata.points` & `metadata.normalizedPoints` (agar resize dan hit-testing akurat di segala arah drag).
4. **Arrow (`Shift+L`)** — segment `LINE` dengan `metadata.variant: 'arrow'`, `metadata.endCap: 'ARROW'`, serta rendering arrowhead chevron di ujung akhir garis.
5. **Frame (`F`)** — container `FRAME` dengan fill `#FFFFFF` dan `metadata.clipContent: true`.
6. **Section (`Shift+S`)** — container `SECTION` baru yang didaftarkan bersih di `NODE_TYPES` (`isContainer: true, isCanvasNode: true`), `SUPPORTED_NODE_TYPES`, `renderSectionShape`, `pageRenderer` label, dan `layersPanel.js` (`isContainer`).

*Catatan Tool Registry*: Jumlah tool kanonikal tetap tepat **11** (`EDITOR_TOOLS.length === 11`). `pen` (`P`), `text` (`T`), dan `comment` (`C`) tetap berstatus `'placeholder'` sesuai jadwal Stage 09/13.

## 3. Arsitektur & File Utama
- **`packages/editor-core/src/drawing/drawingOperations.js`** *(Baru — murni, tanpa DOM/Canvas/Express)*:
  - `DRAWING_TOOL_IDS`, `DEFAULT_MIN_DRAW_SIZE = 4`, `LINE_SNAP_STEP_DEG = 15`.
  - `isDrawingTool(toolId)`, `getDrawingToolSpec(toolId)`.
  - `computeDrawnGeometry(toolId, startDoc, currentDoc, { shiftKey, altKey })`:
    - `Shift`: mengunci rasio 1:1 untuk box (`rectangle`, `ellipse`, `frame`, `section`); melakukan snap sudut `15°` untuk segment (`line`, `arrow`).
    - `Alt/Option`: menggambar dari titik tengah untuk box (bisa digabung `Shift+Alt`).
    - Segment menyimpan `points` dan `normalizedPoints` sehingga drag terbalik (kanan-ke-kiri, bawah-ke-atas, horizontal, vertikal) serta operasi resize tetap presisi.
  - `isValidDrawnGeometry(toolId, geometry, minSize)`: menolak klik tunggal/drag di bawah threshold (mendukung garis horizontal `h=0` dan vertikal `w=0` selama panjang Euclidean `>= minSize`).
  - `getNextDrawnLayerName(documentEngine, pageId, toolId)`: penamaan berurutan anti-duplikat (`Rectangle 1`, `Ellipse 1`, dst.).
  - `buildDrawnNodeInput(...)` (selalu `index: 0` sesuai **`DEC-010` revised**), `buildDraftPreviewNode(...)`, dan `createDrawingSession()` (state machine `begin`/`update`/`cancel`/`commit` dengan guard anti-duplikasi commit).
- **`packages/document-engine/src/constants.js`**: mendaftarkan `NODE_TYPES.SECTION` sebagai container canvas (memperbaiki key icon `[NODE_TYPES.SECTION]: 'ico-section'` yang sebelumnya `undefined` di `state.js` dan `webRoutes.js`).
- **`packages/canvas-engine/src/`**:
  - `constants.js`: menambahkan `SUPPORTED_NODE_TYPES.SECTION` *(mempertahankan `CANVAS_ENGINE_INFO.stage = 'STAGE-04'` demi kontrak uji Stage 04)*.
  - `shapeRenderer.js`: menambahkan `renderSectionShape()` dan `drawArrowHead()` / `resolveLinePolyline()` (mendukung `normalizedPoints` → fallback `points`).
  - `nodeRenderer.js`: memetakan `SECTION` ke `renderSectionShape()`.
  - `pageRenderer.js`: merender label header untuk root `SECTION` (selain `FRAME`).
  - `hitTest.js`: menguji segmen aktual `normalizedPoints` / `points` pada `LINE` dan `Arrow`.
  - `renderer.js` & `canvasEngine.js`: menambahkan API transient preview `setDraftNode(node | null)` / `getDraftNode()` yang dirender di koordinat dokumen tanpa memodifikasi Document Engine sebelum commit.
- **`packages/shared/src/tools.js`**: mengaktifkan status `'active'` untuk `frame`, `section`, `rectangle`, `ellipse`, `line`, dan `arrow`.
- **`apps/web/public/js/editor/viewport.js`**: mengintegrasikan gestur `draw` pada Pointer Events (`pointerdown` → live preview `pointermove` → valid commit `pointerup` → cancel bersih pada `pointercancel`/`lostpointercapture`/`window.blur`/`Escape`), auto-select node baru, emit `layer:structure-changed` (`action: 'create'`), dan kembali ke tool `move`.
- **`apps/web/public/js/components/layersPanel.js`**: menambahkan `SECTION` pada `isContainer` dan mendengarkan `layer:structure-changed` (`action === 'create'`) agar tree langsung refresh.
- **`apps/web/public/css/editor.css`**: menambahkan `cursor: crosshair;` untuk 6 drawing tool aktif.
- **`apps/server/src/services/workspaceService.js`, `apps/web/routes/webRoutes.js`, `apps/web/views/pages/index.ejs`, `apps/web/views/partials/topbar.ejs`, `apps/web/public/js/components/toolbar.js`**: menyinkronkan label stage ke `STAGE-07` / `Stage 07`.

## 4. Database & Integritas
- **Tidak ada perubahan skema SQLite** maupun file migrasi (`database/migrations/0000_initial_foundation.sql` utuh).
- `storage/hf-fig.db` tetap utuh (`integrity_check: ok`).

## 5. Pengujian & Verifikasi
- **`tests/drawing-tools.test.js`** *(Baru — 6 test suites)*:
  - Tool registry & shortcut kanonikal (`R`, `O`, `L`, `Shift+L`, `F`, `Shift+S`).
  - Geometri, drag terbalik, `Shift` (1:1 & snap `15°`), `Alt` (center-origin), `Shift+Alt`, validasi threshold & garis horizontal/vertikal.
  - Konversi koordinat di zoom `25%`, `50%`, `100%`, `200%` + pan offset.
  - Lifecycle `createDrawingSession` (preview, commit tunggal, guard anti-duplikasi commit, cancel rollback, penolakan drag terlalu kecil).
  - Integrasi penuh seluruh 6 tool di `index 0` (`DEC-010`), auto-select, draft preview non-mutating, render spy arrowhead, hit-test diagonal terbalik (lolos titik tengah, gagal di sudut kosong), move, hide/fallthrough, lock, dan resize preserving `normalizedPoints`.
  - Live HTTP serving `200 OK` untuk seluruh modul Stage 07.
- **`tests/navigation-toolbar.test.js`**: diperbarui untuk status tool aktif Stage 07 (6 aktif baru + `move`/`hand` = 8 aktif; `pen`/`text`/`comment` = 3 placeholder).
- **`tests/app-regression.test.js`**: diperbarui ke `STAGE-07`.
- **Hasil Verifikasi**:
  - `npm test`: **`59/59` PASS** (`0` fail — mencakup `44` test awal Stage 00–07 + `10` test UX refinement `[0.8.1]` + `5` test custom cursor `[0.8.2]`).
  - `compile_applet`: Build succeeded.
  - `lint_applet`: **88 JavaScript modules** syntax verified (`0` errors).
  - **SQLite**: `integrity_check: ok` (`SQLite 3.54.1`, `1` migration, `3` tables, `0` documents; tanpa perubahan skema).
  - **Keterbatasan**: Headless Chromium / Playwright tidak tersedia di kontainer (`NO_HEADLESS_BROWSER`).

### 5.1 UX Refinement — Resize Cursor & Line/Arrow Endpoint Editing (`[0.8.1]`)
1. **Perbaikan Resize Cursor (Akar Masalah & Solusi)**:
   - **Akar Masalah**: Cursor handle sebelumnya di-hardcode statis di CSS (`editor.css`) sehingga salah arah saat objek diputar (rotasi), serta hilang/kembali ke default ketika pointer keluar dari kotak handle 8px selama drag.
   - **Solusi**:
     - Menambahkan helper murni `getResizeHandleCursor(handle, rotationDeg)` dan `getHandleCursor(handle, rotationDeg, { isTransforming })` di `packages/editor-core/src/selection/selectionBounds.js` (diekspor melalui `packages/editor-core/src/index.js`).
     - Mengkuantisasi sudut normal handle terotasi (mod `180°`) ke sektor `45°`: `ew-resize`, `nwse-resize`, `ns-resize`, `nesw-resize`. Rotate handle menggunakan `grab` / `grabbing` saat aktif; endpoint handle menggunakan `move`.
     - `selectionOverlay.js` menyinkronkan `style.cursor` setiap handle secara dinamis berdasarkan `box.rotation`.
     - `viewport.js` + `editor.css` (`.is-dragging-cursor` & `--hf-fig-active-cursor`) mengunci cursor gestur selama drag `resize`/`rotate`/`endpoint` dan membersihkannya saat commit, cancel, `Escape`, `pointercancel`, `lostpointercapture`, `blur`, dan `destroy`.
     - **Geometri resize tidak diubah.**
2. **Line & Arrow Endpoint Editing (Akar Masalah & Solusi)**:
   - **Akar Masalah**: `LINE` dan `Arrow` sebelumnya hanya memiliki 8 box resize handle yang bertumpuk pada garis horizontal/vertikal/pendek dan tidak menyediakan kontrol endpoint `start`/`end` independen.
   - **Solusi**:
     - Menambahkan modul murni `packages/editor-core/src/selection/endpointOperation.js` (tanpa DOM/Canvas/Express, memakai ulang `metadata.normalizedPoints` & `metadata.points`): `isLineNode`, `isArrowNode`, `getLineEndpointsInDoc`, `computeUpdatedLineFromEndpoints`, `beginEndpointOperation`, `updateEndpointOperation`, `commitEndpointOperation`, `cancelEndpointOperation`.
     - Menambahkan `SELECTION_MODES.ENDPOINT = 'endpoint'` di `selectionState.js` serta integrasi `isSingleLineSelected`, `getEndpointPositions`, `startEndpointEdit`, `updateEndpointEdit`, `endEndpointEdit`, `cancelEndpointEdit` (dan rollback di `cancelActiveTransforms`) di `selectionEngine.js`.
     - Untuk `Arrow`, arrowhead **selalu tetap berada di endpoint `end`** dan menyesuaikan arah secara akurat bahkan saat `start` digeser melewati `end`.
     - Mendukung drag independen `start`/`end`, drag bodi untuk memindahkan objek, `Shift` angle snapping `15°`, serta rollback penuh (termasuk `rotation` & `metadata` awal) pada `Escape`/`pointercancel`/`lostpointercapture`/`window.blur`.
     - Menambahkan `.selection-endpoints-layer` dengan tombol `[data-endpoint-handle="start"]` dan `[data-endpoint-handle="end"]` di luar `.selection-overlay` pada `canvas-viewport.ejs` (tanpa inline `style=`/`on*=`) dengan class `.is-arrow-end` khusus untuk ujung panah, serta menyembunyikan 8 box handle saat garis tunggal dipilih (`.selection-overlay.is-line-selected`).
     - Menambahkan readout live `length · angle°` pada badge seleksi saat mode `endpoint`.
3. **Suite Uji Tambahan**: `tests/stage07-ux-refinement.test.js` (`10` test baru — mapping cursor di `0°`/`45°`/`90°`/`135°`/`180°`/`270°`/`-45°`, deteksi Line/Arrow/non-line/curve, drag independen `start`/`end`, render spy arrowhead tip, body move, `Shift` snap `15°`, rollback termasuk `rotation`, edit garis terotasi + zoom `25%–200%`, hit-test & `DEC-010`, serta kontrak SSR tanpa inline `style=`/`on*=`).

### 5.2 Final UX Refinement — Custom SVG Resize & Rotate Cursor System (`[0.8.2]`)
1. **Keputusan Pendekatan**: Menggunakan **native CSS `cursor: url("data:image/svg+xml,...") 12 12, <fallback>`** berbasis generator SVG murni ter-cache (`Map`) — bebas lag tracking JS, nol reflow, bebas konflik `pointer-events`, dan tetap tajam pada berbagai zoom & permukaan kanvas gelap/terang.
2. **Modul Baru (`packages/editor-core/src/selection/cursorSystem.js`)**:
   - `CURSOR_SIZE = 24`, `CURSOR_HOTSPOT = { x: 12, y: 12 }` (terpusat penuh; geometri berada dalam radius `< 10px` sehingga tidak terpotong di sudut mana pun).
   - `getResizeCursorAngle(handle, rotationDeg)`: sudut kontinu `[0, 180)` untuk sudut rotasi arbitrer (bukan hanya `45°`/`90°`).
   - `buildResizeCursorSvg(angleDeg, { active })`: panah ganda presisi minimal (`#FFFFFF` fill + `#111318` outline, aksen `#0D99FF` saat drag aktif).
   - `buildRotateCursorSvg(angleDeg, { active })`: panah busur lengkung dua arah minimal (`#FFFFFF` + `#111318`, aksen `#0D99FF` saat drag aktif) yang ikut berputar live mengikuti sudut objek.
   - `buildSvgCursorValue`, `getCustomResizeCursor`, `getCustomRotateCursor`, `getCustomHandleCursor`, `clearCustomCursorCache` (diekspor melalui `packages/editor-core/src/index.js`).
3. **Single Source of Truth & Preservasi Fitur**:
   - Menghapus deklarasi statis `nwse-resize`/`nesw-resize`/`ew-resize`/`ns-resize` dan `grab`/`grabbing` dari `.selection-handle.*`/`.selection-rotate-handle` di `editor.css`.
   - `selectionOverlay.js` menyinkronkan descriptor SVG ke seluruh 8 resize handle dan rotation handle; `viewport.js` mengunci cursor aktif saat drag, memutar cursor rotasi secara live saat `rotate`, dan membersihkan cursor saat `pointerup`, `Escape`, `pointercancel`, `lostpointercapture`, `window.blur`, `destroy`, serta `workspace:layout-changed` saat idle.
   - Fitur **Line dan Arrow Endpoint Editing**, geometri resize, `DEC-010`, dan seluruh Stage 00–06.5 dipertahankan 100% utuh.
4. **Suite Uji Tambahan**: `tests/stage07-custom-cursor.test.js` (`5` grup uji — semua 8 handle, sudut arbitrer `0°/17°/33°/45°/90°/127°/180°/270°/-23°/-45°/395°`, hotspot & encoding URI, cache reuse, state aktif/idle rotasi, kontrak CSS/overlay/viewport, preservasi endpoint editing, dan live HTTP `200 OK` untuk `cursorSystem.js`).

## 6. Out of Scope (Tidak Diimplementasikan pada Stage 07)
- Edit numerik penuh X/Y/W/H/Stroke/Corner Radius di Right Inspector (**Stage 08**).
- Text Engine (**Stage 09**), Undo/Redo (**Stage 10**), Save/Load SQLite penuh (**Stage 11–12**), Pen/Vector edit mode & Boolean (**Stage 13**), Components (**Stage 14**), Prototyping (**Stage 15**).
- Tool `Scale (K)` tidak ditambahkan karena registry kanonikal terkunci pada 11 tool.

## 7. Status Akhir
**`STAGE 07 — READY FOR REVIEW`** *(Jangan memulai Stage 08 sebelum persetujuan eksplisit pengguna.)*
