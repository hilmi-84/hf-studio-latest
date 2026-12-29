# STAGE 04 — CANVAS ENGINE

- **Status Stage**: `Ready for Review`
- **Tanggal Pembaruan**: `2026-12-27`
- **Identitas Produk**: **HF Fig** *(sebelumnya **Figmi**)*
- **Catatan Persetujuan Pengguna**: Menunggu peninjauan dan persetujuan eksplisit dari pengguna sebelum memulai **Stage 05 — Selection Engine**.

---

## 1. Stage Overview & Objectives

Stage 04 membangun **Canvas Engine (`packages/canvas-engine/`)** sebagai subsistem visualisasi dan kamera 2D HTML Canvas yang terpisah bersih dari UI DOM, sementara **Document Engine (`packages/document-engine/`)** tetap menjadi satu-satunya sumber kebenaran (*single source of truth*) bagi dokumen, halaman, dan hierarki node.

Sasaran utama Stage 04:
1. Menghapus artboard CSS/DOM statis (`.canvas-stage`, `.artboard-frame`, `.canvas-grid-layer`, `.dynamic-page-stage`, `.engine-node`) beserta duplikasi transform/grid dari viewport Stage 01–03.
2. Menyediakan rendering HTML Canvas 2D deterministik dengan `devicePixelRatio` (`dpr`) scaling, background halaman aktif, adaptive zoom-aware workspace grid, root frame labels, dan render hierarki node (`FRAME`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE`, preview `TEXT`, serta fallback tipe node tak dikenal).
3. Menyediakan kamera tunggal (`createCamera`) untuk pan, cursor-anchored zoom, bounds clamping, `zoomToFit`, dan `reset`, serta transformasi koordinat dua arah (`documentToViewport`, `viewportToDocument`, `documentToCanvasPixels`, `canvasPixelsToDocument`, `getCanvasTransformMatrix`).
4. Menyediakan basic point-in-object `hitTest` yang menghormati `visible`, rotasi pusat derajat, `FRAME.clipContent`, dan traversal front-to-back (`index 0` → `length - 1`, children sebelum parent) untuk klik kiri pemilihan node maupun klik kanan context menu.

---

## 2. Scope & Acceptance Criteria

- [x] Paket modular murni ES Modules `@hf-fig/canvas-engine` (`packages/canvas-engine/src/`) dengan **nol** pemanggilan langsung `document`, `window`, `ResizeObserver`, atau `requestAnimationFrame` global — seluruh dependensi browser (`ctx`, `canvas`, `documentEngine`, `schedulerAdapter`) disuntikkan via `createCanvasEngine(options)`.
- [x] Sistem koordinat tunggal (`coordinateSystem.js`) dan matriks transform Canvas terkalibrasi DPR (`[zoom*dpr, 0, 0, zoom*dpr, -cam.x*zoom*dpr, -cam.y*zoom*dpr]`).
- [x] Render scheduler berbasis antrean frame (`renderScheduler.js`) yang melakukan coalescing beberapa `requestRender()` menjadi satu render pass serta mendukung `start()`, `stop()`, `renderNow()`, dan pembersihan total di `destroy()`.
- [x] Dukungan penuh bentuk & gaya node dari Document Engine: multi-fills, multi-strokes (`CENTER`/`INSIDE`/`OUTSIDE` + `dashPattern`), corner radius, opacity bertingkat (`parent * child`), rotasi berpusat tengah (derajat), `FRAME.clipContent` (`clip()`), skip `visible: false`, error-safe `try { ... } finally { ctx.restore(); }` per node, dan fallback aman untuk tipe node tidak dikenal.
- [x] Integrasi penuh dengan editor workspace (`canvas-viewport.ejs`, `viewport.js`, `zoom.js`, `pan.js`, `contextMenu.js`, `layout.css`, `editor.css`) memakai satu kamera Canvas Engine + ruler horizontal/vertikal dinamis + `.selection-overlay` terproyeksi dari Document Engine.
- [x] `ResizeObserver` viewport memutakhirkan ukuran Canvas & backing store DPR tanpa mereset posisi kamera/zoom pengguna.
- [x] Tidak melanggar batas Stage 05+: tidak ada marquee selection, drag-to-move, resize handles interaktif, rotate handles, multi-selection, edit teks kanvas, vector pen editor, undo/redo, atau persistensi penuh DB.
- [x] Suite uji terotomasi `tests/canvas-engine.test.js` dan `tests/app-regression.test.js` + `npm run build` + `npm run lint` + `npm run db:migrate` lulus 100%.

---

## 3. Arsitektur & Kontrak Modul (`packages/canvas-engine/src/`)

| File | Tanggung Jawab |
| :--- | :--- |
| `constants.js` | Metadata `CANVAS_ENGINE_INFO` (`STAGE-04`, `active`), konstanta kamera/grid/viewport default, `SUPPORTED_NODE_TYPES` |
| `errors.js` | Kelas error terstruktur `CanvasEngineError` |
| `utils.js` | Validasi angka finite (`assertFiniteNumber`), `clamp`, `degToRad`, `parseHexColor`, `resolveColorWithOpacity` |
| `coordinateSystem.js` | `documentToViewport`, `viewportToDocument`, `documentToCanvasPixels`, `canvasPixelsToDocument`, `getCanvasTransformMatrix`, `getVisibleDocumentBounds` |
| `camera.js` | `createCamera` (`getState`, `setState`, `panBy`, `zoomAt`, `setZoomAt`, `zoomToCenter`, `zoomIn`, `zoomOut`, `zoomToFit`, `reset`, `clampZoom`, `onChange`) |
| `viewport.js` | `createViewport` untuk dimensi CSS viewport, `dpr` clamp (`1..3`), `pixelWidth`/`pixelHeight`, dan sinkronisasi optional `canvas.width`/`height` |
| `renderScheduler.js` | `createRenderScheduler` dengan DI `requestFrame`/`cancelFrame` dan coalescing frame |
| `styleResolver.js` | `resolveNodeFills`, `resolveNodeStrokes`, `resolveNodeOpacity`, `resolveCornerRadius` |
| `clipping.js` | `traceRoundedRectPath` (tanpa bergantung `ctx.roundRect`) dan `applyFrameClip` |
| `gridRenderer.js` | `computeAdaptiveGridStep` dan `renderGrid` dalam ruang layar piksel |
| `shapeRenderer.js` | Renderer untuk `FRAME`, `GROUP` (hanya melukis jika ada fill/stroke eksplisit), `RECTANGLE`, `ELLIPSE` (+ fallback Bezier), `LINE` (`variant === 'curve'`, `metadata.points`, diagonal/axis), preview `TEXT`, dan fallback tipe tak dikenal |
| `nodeRenderer.js` | `renderNodeBranch` rekursif dengan jaminan keseimbangan `ctx.save()`/`ctx.restore()`, isolasi error per node, serta pelaporan statistik `renderedNodes` & `errors` |
| `pageRenderer.js` | `renderPageTree` (transformasi matriks kamera+DPR + root frame labels) |
| `renderer.js` | `createRenderer().renderFrame` (clear canvas, background halaman aktif, adaptive grid, hierarki halaman) |
| `hitTest.js` | `toNodeUnrotatedPoint`, `isPointInRect`, `isPointInEllipse`, `distancePointToSegment`, `isPointInNode`, `hitTestPage` (front-to-back `0` → `length - 1`, children sebelum parent, + clipping) |
| `canvasEngine.js` | Facade pabrik `createCanvasEngine(options)` mengorkestrasi kamera, viewport, scheduler, renderer, hit testing, dan lifecycle |
| `index.js` | Titik ekspor publik `@hf-fig/canvas-engine` |

### Konvensi Koordinat Document Engine vs Render Kanvas
Pada `packages/document-engine/src/initialDocument.js`, `node.position` tiap node disimpan dalam **koordinat halaman/dokumen absolut** (misalnya `navGroup` di `{64,36}` dan anaknya `node-rect-navbg` juga di `{64,36}`). `nodeRenderer.js` dan `hitTest.js` memanfaatkan `node.position` secara langsung dalam ruang dokumen sembari tetap menelusuri tree induk-anak untuk urutan stacking, pewarisan `visible`, perkalian `opacity`, dan clipping `FRAME.clipContent`.

### Aturan Final Stacking Order HF Fig (Koreksi Stage 04 — `DEC-010`)
- **Urutan data (`rootNodeIds`, `childIds`) tidak diubah**: Panel Layers / Document Engine tetap menjadi *single source of truth* (`index 0` = paling atas di panel Layers / paling depan visual; index terakhir = paling bawah / paling belakang visual).
- **Traversal Rendering (`pageRenderer.js` & `nodeRenderer.js`)**: Parent dirender sebelum children-nya, dan sibling dirender terbalik dari **`length - 1` → `0`**. Dengan demikian, **layer paling bawah (index terakhir) dirender PERTAMA (paling belakang)**, dan **layer paling atas (`index 0`) dirender TERAKHIR (tampil paling depan)** — konsisten pada root maupun nested `FRAME` dan `GROUP`.
- **Perubahan Urutan (`reorderNode()`)**: `packages/document-engine/src/engine.js` mengekspor `reorderNode(nodeId, targetIndex)` (`0` = paling atas / depan, clamped `[0, length - 1]`); setiap `renderNow()`/`requestRender()` dan `hitTest()` membaca `getNodeTree()` terbaru tanpa cache usang.
- **Konsistensi Hit-Testing (`hitTest.js`)**: `hitTestPage()` menelusuri cabang dari **`index 0` → `length - 1`** (serta children sebelum parent sambil menghormati `visible !== false` dan `FRAME.clipContent`) sehingga objek visual paling depan selalu menjadi target hit-test pertama.
- **Penyesuaian Dokumen Contoh (`initialDocument.js`)**: Urutan sibling di dalam contoh bawaan `Noktura` (`navGroup`, `heroFrame` curve/orb, `featureCard`) disesuaikan agar teks/tombol berada di indeks lebih atas dan tidak tertutup latar belakang buram.

---

## 4. Integrasi Workspace (`apps/web/` & `apps/server/`)

- `apps/web/views/partials/canvas-viewport.ejs`: Mengganti DOM stage/grid CSS dengan `<canvas class="hf-canvas-surface" data-canvas-surface aria-label="HF Fig design canvas"></canvas>`, menambahkan `.canvas-ruler-corner`, mempertahankan `.canvas-ruler-h`, `.canvas-ruler-v`, `.selection-overlay`, `bottom-toolbar`, hint, dan `.canvas-quick-zoom` tanpa inline `style=` atau `on*=`.
- `apps/web/public/js/editor/viewport.js`: Menginisialisasi `createCanvasEngine` dengan `schedulerAdapter` (`requestAnimationFrame`/`cancelAnimationFrame`), memasang `ResizeObserver` untuk memutakhirkan backing store tanpa mereset kamera setelah fit awal, menyinkronkan ruler dinamis (`computeAdaptiveGridStep`) dan `.selection-overlay` terproyeksi (`documentToViewport` + `zoom` + rotasi pusat), menangani left-click `hitTest` untuk pemilihan node / notifikasi layer terkunci, dan memicu `requestRender()` saat `selection:select`, `layer:toggle-visibility`, `node:preview-updated`, `canvas:background-changed`, `page:changed`, atau `view:toggle-grid`.
- `apps/web/public/js/editor/zoom.js` & `pan.js`: Mendelegasikan seluruh operasi pan drag, wheel pan, cursor-anchored wheel zoom, tombol `+`/`-`, menu preset zoom, dan `zoom-fit` secara eksklusif ke `canvasEngine.camera` dan `canvasEngine.fitActivePage()`.
- `apps/web/public/js/components/contextMenu.js`: Menggunakan `state.canvasEngine.hitTest(...)` saat klik kanan di atas `<canvas>` sehingga context menu membidik objek Document Engine secara akurat.
- `apps/web/public/css/{layout,editor}.css`: Menghapus aturan CSS stage/sample/grid duplikat dan menambahkan styling `.hf-canvas-surface`, `.canvas-ruler-corner`, `.ruler-tick`, serta `.selection-overlay` dengan `transform-origin: center center`.
- Penanda Stage diperbarui konsisten ke `STAGE-04` / `Stage 04 · HF Fig` di `workspaceService.js`, `webRoutes.js`, `index.ejs`, `topbar.ejs`, `toolbar.js`, dan `tests/app-regression.test.js`.

---

## 5. Daftar File yang Dibuat & Diubah

### File Dibuat
- `packages/canvas-engine/package.json`
- `packages/canvas-engine/src/{constants,errors,utils,coordinateSystem,camera,viewport,renderScheduler,styleResolver,clipping,gridRenderer,shapeRenderer,nodeRenderer,pageRenderer,renderer,hitTest,canvasEngine}.js`
- `tests/canvas-engine.test.js`
- `docs/stages/STAGE-04-CANVAS-ENGINE.md`

### File Diubah
- `packages/canvas-engine/src/index.js`
- `apps/web/views/partials/canvas-viewport.ejs`
- `apps/web/public/css/{layout,editor}.css`
- `apps/web/public/js/core/state.js`
- `apps/web/public/js/editor/{viewport,zoom,pan}.js`
- `apps/web/public/js/components/{contextMenu,toolbar}.js`
- `apps/server/src/services/workspaceService.js`, `apps/web/routes/webRoutes.js`, `apps/web/views/pages/index.ejs`, `apps/web/views/partials/topbar.ejs`
- `tests/app-regression.test.js`
- Dokumentasi Stage 03 (`Approved`), `docs/*.md`, dan `docs/FULL/*.md`

---

## 6. Hasil Pengujian & Bukti Aktual

- **Test Suite Terotomasi (`npm test` -> `node --test tests/*.test.js`)**: **PASS (`14/14` subtests passed, `0` failed)**:
  - `tests/canvas-engine.test.js` (8 suite uji): validasi factory & error, scheduler coalescing & `destroy()`, kamera pan/zoom anchor/clamping/`zoomToFit`/`reset`, akurasi round-trip transform & DPR `2x`, renderer dengan spy `CanvasRenderingContext2D` (semua shape, multi-fill/stroke, dash, opacity bertingkat, rotasi, clip frame, hidden skip, error-safe balanced `save`/`restore`), hit-test (rect, rotated rect, ellipse, line, clipped bounds), integrasi penuh Document Engine Stage 03 (multi-page `HF Plays`/`Noktura`/`TikTok` & mutasi live), **serta 2 suite regression stacking order** (objek root bertumpuk, nested `FRAME`/`GROUP`, parent sebelum children, clipped child overflow vs sibling luar frame, `reorderNode()` + redraw + hit-test parity).
  - `tests/document-engine.test.js` (5 suite uji Stage 03 + unit test `reorderNode()` clamping & error handling): **PASS** tanpa regresi.
  - `tests/app-regression.test.js` (HTTP regression Stage 04): **PASS** (`data-stage="STAGE-04"`, `<canvas ... data-canvas-surface`, hilangnya `canvas-grid-layer` & `data-page-artboard=`, `/packages/canvas-engine/src/index.js` `200`, `app: "hf-fig"`, `stage: "STAGE-04"`, PNG logo & favicon, `0` inline `style=`, `0` inline `on*=`, validasi payload Document Engine).
- **Syntax & Lint (`npm run build` & `npm run lint`)**: **PASS (`Syntax verified for 63 JavaScript modules.`)**.
- **Core Purity Check**: `grep` pada `packages/canvas-engine/src` mengonfirmasi nol referensi langsung ke `document.`, `window.`, `ResizeObserver`, `requestAnimationFrame`, atau `cancelAnimationFrame`.
- **Database Migration (`npm run db:migrate`)**: **PASS** (`SQLite 3.54.1`, `appliedMigrations: 1`, `tableCount: 3`, `documentCount: 0`).
- **Live Server Port 3000 (`curl`)**: **PASS (`200 OK` pada `/`, `/api/health`, `/api/documents`, `/packages/canvas-engine/src/{index,canvasEngine}.js`, `/static/js/editor/viewport.js`, `/static/css/editor.css`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`)**.
- **Verifikasi Tidak Dijalankan (Keterbatasan Environment)**: `which playwright chromium chromium-browser google-chrome` mengembalikan kosong sehingga otomatisasi browser headless tidak berjalan; daftar periksa verifikasi manual tersedia pada laporan Stage 04.

## 7. Penyempurnaan Workspace: Left Navigation Redesign & Bottom Toolbar Completion (`Ready for Review`)

Pembaruan UX pra-persetujuan Stage 04 (tanpa mengubah status `Ready for Review` dan **tanpa memulai Stage 05**):

- **Vertical Left Navigation (`tool-rail.ejs` → `data-component="left-nav"`)**: Menggantikan rel tool duplikat menjadi navigasi vertikal 3 tab (`aria-orientation="vertical"`):
  1. **`File`** *(aktif secara default)* — menampilkan dua bagian collapsible dari **Document Engine**: **`Pages`** (`getPages()`, `getActivePage()`, `setActivePage()`) dan **`Layers`** (`flattenNodeTree()`, aturan `DEC-010` tetap `index 0` = atas/depan).
  2. **`Agent`** *(placeholder)* — empty state rapi untuk asisten AI masa depan; **Gemini API belum terhubung / tidak ada API key**.
  3. **`HTML to Design`** *(placeholder)* — empty state rapi dengan contoh URL terencana (`https://www.hfplays.com/`, `https://www.hfplays.com/services/hf-plays`); **belum ada URL importer / scraping**.
- **Bottom Toolbar Lengkap & Upward Overflow (`bottom-toolbar.ejs`, `bottomToolbar.js`, `packages/shared/src/tools.js`)**:
  - Menampilkan seluruh **11 tool aktual** terkelompok (Active: `Move`, `Hand`; Placeholder: `Frame`, `Section`, `Rectangle`, `Ellipse`, `Line`, `Arrow`, `Pen`, `Text`, `Comment`). `Pencil` tidak ada di codebase sehingga tidak dibuat palsu.
  - Sumber state tunggal (`state.activeTool` & `tool:select`) + shortcut dari `matchToolShortcut()`.
  - Overflow dropdown `#bottom-toolbar-overflow-menu` dipasang di root dokumen (di luar `.hf-fig-canvas-viewport` yang `overflow: hidden`), terbuka ke **atas** (`position: fixed`), dengan scroll internal, keyboard navigation ARIA, dan penghitungan ulang otomatis saat resize / collapse sidebar.
- **Pengujian**: `tests/navigation-toolbar.test.js` + seluruh suite (`npm test` -> **`17/17` passed**).

---

### Navigasi Terkait
- [FULL Project Overview](../FULL/FULL-PROJECT.md)
- [Master Project Context](../FULL/MASTER-PROJECT-CONTEXT.md)
- [Stage Sebelumnya: STAGE 03 — Document Engine + HF Fig Rebranding](./STAGE-03-DOCUMENT-ENGINE.md)
