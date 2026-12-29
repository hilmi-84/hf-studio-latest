# HF Studio — FULL Changelog (Cumulative Record)

Riwayat kronologis lengkap perubahan kode dan dokumentasi proyek **HF Studio** (featuring **HF Frame**; sebelumnya **HF Fig** / **Figmi**) sejak inisiasi Stage 00 hingga **Stage 19 — Web to Frame** (`package.json: 0.16.0`, Stage 17 **`Approved`**, Stage 18 & Stage 18.5 **`Implementation Complete — Manual Visual Verification Pending`**, Stage 18.6 **`Implementation Partially Complete — Runtime Migration Pending`** [`Node.js v22.24.0` aktif vs target `26.15.1`], Stage 19 **`Implementation Complete — Manual Visual Verification Pending`**, Stage 20 **AI Design Agent System** **`Deferred — Future Development`**, Stage 21–22 **`Planned`**; **Beta Release dihapus** — target stabil langsung **HF Studio v1.0.0**).

---

## [0.16.0 / Stage 19.3] — Stage 19.3: Web to Frame Typography Fidelity & HF Frame Demo Workspace (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Laporan Lengkap: [STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md](../stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md); Zero AI/LLM/Vision API; zero migrasi DB, zero dependensi npm baru)*
- **Web to Frame Typography Fidelity & Missing Font Lock (`captureEngine.js`, `colorAndStyle.js`, `layoutReconstructor.js`, `packages/text-engine/src/{missingFonts,textRuns,index}.js`, `fontLoader.js`, `textEditor.js`, `inspector.js`, `typography.ejs`, `editor.css`)**: Mempertahankan font deklaratif/komputasi, rentang weight variabel (`400 700`), italic, `lineHeightPx`/`Ratio`, `letterSpacing`, `fontVariationSettings`, dan `metadata.fontInfo` tanpa substitusi senyap; menambahkan `doesFontDescriptorMatch`/`collectDocumentMissingFonts` (termasuk dukungan `serializeDocument(documentId)`), penguncian edit layer/run font hilang, kunci Inspector + `[data-missing-font-panel]` + prefill Font Manager, dan pembukaan kunci otomatis saat `fonts:updated`.
- **Public `/demo/frame` Workspace, IndexedDB & Portable `.hf-frame.json` Packages (`webRoutes.js`, `landing.ejs`, `index.ejs`, `topbar.ejs`, `demo-switcher-modal.ejs`, `share-dialog.ejs`, `demoIndexedDb.js`, `demoPackage.js`, `workspaceBackend.js`, `demoSwitcher.js`, `autosave.js`, `app.js`, `viewport.js`, `imageImporter.js`, `imageCache.js`, `toolbar.js`, `developerPanel.js`, `exportPanel.js`, `fontManager.js`, `shareDialog.js`, `webToFrame.js`, `webToFrameController.js`, `importService.js`, `apiRoutes.js`)**: Menyediakan `GET /demo/frame` tanpa login (`"isDemo":true`, `"storageMode":"demo"`, `data-field="demo-badge"`), penyimpanan lokal browser `IndexedDB` (`createDemoIndexedDbStore` mendukung flat `snapshot.nodes` maupun `page.nodes`, dedup SHA-256, `409 ASSET_IN_USE`, auto-recreate), paket `.hf-frame.json` terverifikasi SHA-256 + sanitasi SVG/`javascript:`, serta endpoint `/api/demo/web-to-frame/*` ber-token visitor + CSRF/SSRF/`DEMO_SERVER_WRITE_BLOCKED` dengan **0 penulisan SQLite**.
- **Regression Fix (`imageCropOverlay.js`)**: Memulihkan `const initialGeom = computeCropGeometry(imageWidth, imageHeight);` (`BUG-18.6-01`).
- **Verification**: `tests/stage19-3-typography-demo-workspace.test.js` **`5/5` PASS** (`22.8s` incl. Chromium capture), full `npm test` **`347/348` PASS** (1 mismatch Turn-1 `engines.node`), **`262` JS modules** clean, **`65/65` EJS `CSP_CLEAN`**, **`0`** `window.alert`/`open`/`confirm`/`prompt`, `db:check`/`drizzle-kit`/`storage-audit` `healthy: true` (`49/49` files).

---

## [0.16.0 / Stage 19.2] — Stage 19.2: Universal Font Import, Rich Text Color Editing & Web Reconstruction Fidelity (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Laporan Lengkap: [STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md](../stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md); Zero AI/LLM/Vision API; zero migrasi DB, zero dependensi npm baru)*
- **Universal Custom Font Import & Management (`assetService.js`, `assetController.js`, `apiRoutes.js`, `font-manager-modal.ejs`, `fontManager.js`, `fontLoader.js`, `typography.ejs`, `topbar.ejs`, `index.ejs`, `app.js`, `inspector.js`, `prototypePlayer.js`, `thumbnailGenerator.js`, `devHandoffPackage.js`, `handoffController.js`, `constants.js`)**: Menambahkan endpoint `GET/POST /api/projects/:slug/fonts` dan `DELETE /api/projects/:slug/fonts/:assetId` (validasi magic-byte WOFF2/WOFF/TTF/OTF + `numTables`, batas `2 MiB`, sanitasi nama family, dedup SHA-256 merge weight, isolasi owner, `409 ASSET_IN_USE`), modal Font Manager UI3 gelap aman CSP, 7 generic CSS fonts (`FONT_FAMILIES: 16`), pelacakan status font/await thumbnail, pemuatan font di Prototype Player, serta `@font-face` + `fonts/*` di handoff ZIP.
- **Rich Text Multi-Color Live Editing (`textEditor.js`, `viewport.js`, `canvas-viewport.ejs`, `textRuns.js`, `shapeRenderer.js`, `engine.js`, `editor.css`)**: Backdrop cermin CSP-safe (zero `innerHTML`), retensi `lastSelectionRange` saat klik inspector/color picker/font manager, clipboard internal aman `application/x-hf-frame-richtext`, kelangsungan custom font di `adjustTextRunsForEdit`, posisi underline/strikethrough berbasis `segFontSize`, serta perbaikan bug Undo stale `runs` di `packages/document-engine/src/engine.js`.
- **Web to Frame Fidelity & Grouped Diagnostics (`colorAndStyle.js`, `shapeRenderer.js`, `captureEngine.js`, `assetExtractor.js`, `layoutReconstructor.js`, `webToFrame.js`)**: Parsing `hsl`/`hsla`, sudut `deg`/`rad`/`grad`/`turn`, stop dual-position & `px`/`%`, `repeating-linear-gradient` (maks 64 stop), multi-layer `parseCssLinearGradients`, generic CSS fonts (`approximated: i > 0`), fallback offscreen `backdrop-filter: blur()`, frame placeholder `IFRAME` terisolasi (`IFRAME_PLACEHOLDER`), metadata Grid item/pinning/transition (juga dipertahankan pada leaf shapes), `CSS_TRANSITION_SUMMARY` per viewport, dan diagnostik terkelompok & terdeduplikasi.
- **Verification**: `tests/stage19-2-universal-font-rich-text-fidelity.test.js` **`3/3` PASS** (DB temp terisolasi `HF_STUDIO_DB_PATH`/`HF_STUDIO_STORAGE_DIR`); `stage19-1`, `stage19`, `text-engine`, `text-editor` **PASS**; full `npm test` **`342/343` PASS** (1 mismatch Turn-1 `engines.node`); **`256` JS modules** clean; **`0` pelanggaran CSP EJS**; `db:check`/`drizzle-kit`/`storage-audit` `healthy: true`.

---

## [0.16.0 / Stage 19.1] — Stage 19.1: Web to Frame Reconstruction, Asset Extraction & Typography Refinement (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Laporan Lengkap: [STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md](../stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md); Zero AI/LLM/Vision API; zero migrasi DB, zero dependensi npm baru)*
- **Relative URL, AVIF & Custom Fonts (`urlValidator.js`, `assetService.js`, `captureEngine.js`, `assetExtractor.js`, `importService.js`, `serialization.js`, `colorAndStyle.js`, `fontLoader.js`, `app.js`, `webToFrame.js`, `shareView.js`, `imageImportOperations.js`, `devHandoffPackage.js`, `clipboard.js`, `graphicsInspector.js`, `fill.ejs`, `topbar.ejs`)**: Resolusi URL relatif terhadap `finalPageUrl` via `new URL()` dengan seluruh guard SSRF tetap aktif; dukungan `image/avif` end-to-end (validasi `ftyp` & parser dimensi `ispe`); ekstraksi font WOFF2/WOFF/TTF/OTF (`parseFontFaceRulesFromCss` anti-injection, dedup SHA-256 + merge rentang weight variabel `400 700`/`500 700`, `409 ASSET_IN_USE`, `FontFace` loader khusus same-origin `/api/`).
- **Rich Text Runs, Layout & Diagnostics (`textRuns.js`, `validation.js`, `textLayout.js`, `textOperations.js`, `textSerialization.js`, `shapeRenderer.js`, `layoutReconstructor.js`, `textEditor.js`, `inspector.js`)**: Flat range-based rich text runs (`color`, `MIXED_RUN_STYLE`), render segmen CanvasEngine, edit/cancel non-flattening, Undo/Redo, partial-selection `Mixed` inspector (+ guard `document.createElement` di `inspector.js:681`), CSS Grid/Sticky/Fixed/Filter metadata, reduced-motion settlement, dan deduplikasi diagnostik.
- **Verification**: `tests/stage19-1-web-to-frame-refinement.test.js` **`6/6` PASS**, `stage19` + `text-engine` **`7/7` PASS**, `text-editor` **`2/2` PASS**, full `npm test` **`339/340` PASS** (post-fix; 1 mismatch Turn-1 `engines.node`), **`254` JS modules** clean, **`63/63` EJS `CSP_CLEAN`**, **`0` AI hits**, `db:check`/`drizzle-kit`/`storage-audit` `healthy: true`; live `games.hfplays.com` (`17/17` imgs incl. `4` AVIF, `2/2` WOFF2, `3` richText, `585` node).

---

## [0.16.0 / Stage 19] — Stage 19: Web to Frame (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Laporan Lengkap: [STAGE-19-WEB-TO-FRAME.md](../stages/STAGE-19-WEB-TO-FRAME.md); Zero AI/LLM/Vision API; zero migrasi DB, zero dependensi npm baru)*
- **Pure Deterministic Engine (`packages/editor-core/src/webToFrame/{constants,colorAndStyle,layoutReconstructor,index}.js`, `packages/editor-core/src/index.js`)**: Mengurai warna CSS, gradien linear, `box-shadow`, border, corner-radius, dan font stack menjadi node native HF Frame (`FRAME`, `TEXT` via `normalizeTextData`, `RECTANGLE`, `ELLIPSE`, `LINE`) sesuai urutan `DEC-010`, perbandingan responsif Desktop (`1440×900`) vs Mobile (`390×844`), diagnostik 4 kategori jujur (`supported`, `approximated`, `unsupported`, `failedExtraction`), dan penempatan Undo/Redo atomik (`placeWebToFrameNodes()`).
- **Isolated Chromium Capture, SSRF Guard, Asset Sanitization & Atomic Import (`apps/server/src/services/webToFrame/{urlValidator,captureEngine,assetExtractor,importService}.js`, `apps/server/src/controllers/webToFrameController.js`, `apps/server/src/routes/apiRoutes.js`)**: Validasi SSRF IPv4/IPv6 + DNS pinning + revalidasi redirect, `chrome-headless-shell` (`Chromium 155.0.8059.12`) via CDP `WebSocket` terisolasi (`Fetch.enable` subrequest check, strip `Cookie`/`Authorization`, batas `6000px`/`600` node, cleanup total di `finally`), validasi magic byte + sanitasi SVG (`sanitizeSvgContent`) + deduplikasi SHA-256 ke sesi preview memori-only (`10 menit`, maks `3`/user, CSP `sandbox`), dan commit atomik SQLite `tx.immediate()` (termasuk perbaikan `BUG-19-01` URL kanonik `formatProjectUrl(docId)`).
- **UI3 Dark Entry Point & Import Preview Modal (`tool-rail.ejs`, `left-sidebar.ejs`, `topbar.ejs`, `web-to-frame-modal.ejs`, `index.ejs`, `webToFrame.js`, `toolbar.js`, `app.js`, `editor.css`)**: Panel kiri `Web`, menu `HF Frame ▸ Web to Frame...` (tanpa mengganggu `Import image...`), modal preview referensi vs native `CanvasEngine` canvas, Layer Tree, Diagnostics, Responsive diff, Cancel, Insert into Current Page, dan Create New HF Frame Document.
- **Verification**: **`7/7`** `stage19-web-to-frame.test.js` + `navigation-toolbar.test.js` PASS; full **`npm test` `334/334` PASS** (`59` suites, `84,365.47 ms`); **`251` JS modules** syntax ok; **`63/63` EJS views `CSP_CLEAN`**; **`0` AI imports**; `db:check` & `db:storage-audit` `healthy: true`; `drizzle-kit check` PASS; live HTTP + Chromium `/login` (`22` nodes) PASS. Verifikasi visual UI manual tetap **`Pending`**.

---

## [0.16.0 / Stage 18.6] — Stage 18.6: Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration (2026-12-29) — `Implementation Partially Complete — Runtime Migration Pending`
*(Laporan Lengkap: [STAGE-18.6.md](../stages/STAGE-18.6.md); Handoff: [STAGE-18.6-HANDOFF.md](../stages/STAGE-18.6-HANDOFF.md); Dependency: Stage 17, 18, 18.5; zero migrasi DB, zero dependensi npm baru)*
- **Interactive Image Crop Mode & Non-Destructive Model (`packages/graphics-engine/src/fills.js`, `packages/editor-core/src/image/imageCropOperations.js`, `packages/canvas-engine/src/{styleResolver,thumbnailRenderer}.js`, `apps/web/public/js/editor/{imageCropOverlay,viewport}.js`, `apps/web/public/js/core/{keyboard,thumbnailGenerator,app}.js`, `apps/web/public/js/components/{graphicsInspector,sidebar,layersPanel}.js`, `apps/web/views/partials/{canvas-viewport,inspector/fill}.ejs`, `apps/web/public/css/editor.css`)**: Double-click pada image layer (Canvas/Layers panel) atau `"Crop image"` membuka overlay CSP-safe (ghost image, 4 scrim panels, 8 rotation-aware handles, pan-inside-crop, `Freeform`/`1:1`/`4:3`/`3:2`/`16:9`, `Reset`/`Cancel`/`Apply` atomik Undo/Redo). Model `crop: { x, y, width, height }` mempertahankan `fill.assetId` asli, menolak payload invalid client/server (`400 INVALID_DOCUMENT_SNAPSHOT`), tetap menerima dokumen lama tanpa `crop`/`crop: null`, dan meneruskan `imageProvider` ke thumbnail renderer.
- **Top Navigation Refinement & Version Bump (`apps/web/views/partials/topbar.ejs`, `apps/web/views/pages/index.ejs`, `apps/web/public/css/{layout,editor}.css`, `/package.json`)**: Urutan tepat `[HF Frame dropdown] [Undo] [Redo] | [Title] [Saved] [HF Frame v0.16.0]`, menghapus `.topbar-center` dan `<span class="doc-folder">· Drafts</span>`, menaikkan versi ke `0.16.0`, dan `?rev=18.6`.
- **Node.js `26.15.1` Config Migration & Isolated Compatibility Verification (`/package.json`, `/.nvmrc`, `/.node-version`)**: Menambahkan `"engines": { "node": ">=26.15.1" }`, `/.nvmrc`, dan `/.node-version` (mempertahankan `bun.lock`). Uji biner resmi SHA-256-verified **`Node.js v26.15.1`** (`npm 11.21.3`, `ABI 147`, `SQLite 3.54.1`) lulus **`330/330` tests (`54.2 s`)** dan `db:check` tanpa native rebuild `better-sqlite3 13.2.0`. Runtime aktif Preview AI Studio tetap **`v22.24.0`** sehingga status migrasi runtime aktif tetap **`Pending`**.
- **Master Verification Defect Fixes (`2026-12-29`)**: **`BUG-18-01`** (`devCodeGenerators.js`: uppercase `FIT` → `background-size: contain;`), **`BUG-18.5-01`** (`site.css`: hapus `.topbar-back-link`, `.topbar-back-link:hover`, `.doc-draft-tag`), **`BUG-18.6-01`** (`imageCropOverlay.js`: recompute crop saat image uncached/loading selesai decode tanpa menimpa edit user via `hasUserEdited`), dan **`BUG-18.6-02`** (`graphicsInspector.js`: disable `"Crop image"` di Dev Mode & layer locked + guard click handler).
- **Verification**: Full `npm test` (`58` test files): **`330/330` PASS** di **`Node.js v22.24.0`** (`59,792.61 ms`) dan **`330/330` PASS** di isolated **`Node.js v26.15.1`** (`54,242.33 ms`); **`240` JS modules** syntax ok; **`62/62` EJS views `CSP_CLEAN`**; `npm run db:check` `healthy: true`; `npx drizzle-kit check` PASS. Checklist konsolidasi: [`STAGE-18-18.5-18.6-VERIFICATION.md`](../stages/STAGE-18-18.5-18.6-VERIFICATION.md).

---

## [0.15.0 / Stage 18.5] — Stage 18.5: Developer Mode & Editor UI Refinement (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Laporan Lengkap: [STAGE-18.5.md](../stages/STAGE-18.5.md); Handoff: [STAGE-18.5-HANDOFF.md](../stages/STAGE-18.5-HANDOFF.md); Dependency: Stage 18; zero migrasi DB, zero dependensi npm baru)*
- **Reusable Custom Dropdown untuk Developer Preview & Inspection Sections (`apps/web/views/components/custom-dropdown.ejs`, `apps/web/public/js/components/dropdown.js`, `apps/web/public/css/components/dropdowns.css`, `apps/web/views/partials/inspector/developer.ejs`, `apps/web/public/js/components/developerPanel.js`)**: Menggantikan native `<select id="dev-viewport-preset">` dan bar 5 tab (`Inspect`, `Code`, `Tokens`, `Assets`, `Export`) dengan dua instance komponen custom dropdown UI3 gelap yang dapat digunakan kembali (`role="combobox"`, floating `listbox`, navigasi keyboard/ARIA, indikator pilihan aktif), mempertahankan seluruh 4 preset Preview serta state/data aktif saat berpindah bagian.
- **Developer Panel Resizable & Sinkron dengan Frame Mode (`apps/web/public/css/developer-mode.css`, `apps/web/public/js/core/workspaceLayout.js`)**: Menghapus override lebar tetap `.hf-fig-app.is-dev-mode .hf-fig-inspector` sehingga Frame Mode dan Developer Mode berbagi satu sumber state lebar panel (`rightPanelWidth` / `--hf-fig-inspector-width` / `localStorage`, batas `200px`–`420px`, `minCanvasWidth: 320px`, serta responsif `<= 740px`).
- **Rename `Design` → `Frame`, Cleanup Topbar & Versi Aplikasi Dinamis (`bottom-toolbar.ejs`, `right-inspector.ejs`, `imageImporter.js`, `share-dialog.ejs`, `shareDialog.js`, `modeController.js`, `topbar.ejs`, `canvas-viewport.ejs`, `head.ejs`, `autosave.js`, `toolbar.js`, `app.js`, `workspaceService.js`, `webRoutes.js`, `shareController.js`, `editor.css`, `layout.css`)**: Mengubah nama mode **Design** menjadi **Frame** (tombol, label, tooltip, ARIA, dialog Share, pesan UI); menghapus badge **Draft**, menghapus suffix `r(n)` dari indikator **Saved** (sambil menjaga validasi revisi & `409` internal), mengganti informasi **SQLite** dengan versi dinamis `HF Frame v0.15.0` dari `/package.json`, menghapus shortcut hint di bawah canvas tanpa mematikan fungsi shortcut, memindahkan **Import** ke dalam menu dropdown **HF Frame**, dan menghapus tulisan **Files** di samping HF Frame tanpa merusak navigasi `Back to workspace files` (`backToFilesUrl`).
- **Verification**: `tests/stage18-5-ui-refinement.test.js` **`4/4` PASS**, full **`npm test` `315/315` PASS** across **`57`** test suites (`85,092.13 ms`), `compile_applet` & `lint_applet` PASS (**`237` JS modules**), **`62/62` EJS views `CSP_CLEAN`**, `npm run db:check` `healthy: true`, `npx drizzle-kit check` PASS, `npm run db:storage-audit` `healthy: true`. Verifikasi visual browser tetap **`Pending`** (`NO_HEADLESS_BROWSER`).

---

## [0.15.0 / Stage 18] — Stage 18: Developer Mode & Design Handoff (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Laporan Lengkap: [STAGE-18.md](../stages/STAGE-18.md); Handoff: [STAGE-18-HANDOFF.md](../stages/STAGE-18-HANDOFF.md); zero migrasi DB, zero dependensi baru)*
- **Integrated Design ↔ Dev Mode & Mutation Guards (`modeController.js`, `bottomToolbar.js`, `toolbar.js`, `keyboard.js`, `viewport.js`, `clipboard.js`, `contextMenu.js`, `imageImporter.js`, `layersPanel.js`, `pagesPanel.js`, `autosave.js`, `webRoutes.js`)**: Integrasi Developer Mode ke dalam editor kanonik `/files/frame/:uuid` (`?m=dev` / `?m=design`) sambil mempertahankan `pages/products/frame.ejs` sebagai daftar workspace `/files/frame/`. Menjaga dokumen, halaman, seleksi, kamera/zoom, Undo/Redo, izin read-only, parameter query lain, & `#fragment` lewat `pushState`/`popstate` tanpa menandai dokumen kotor, serta memblokir seluruh mutasi saat Dev Mode aktif.
- **Pure Handoff Core (`packages/editor-core/src/dev/*`)**: Menambahkan `devInspectorModel.js`, `devMeasurements.js`, `devTokens.js`, `devCodeGenerators.js`, `devHandoffPackage.js`, dan `zipBuilder.js` (zero nilai hardcoded, resolusi `INSTANCE` read-only, `Mixed` multi-select, jarak parent/sibling redline, token `--hf-*` `:root`, kode deterministik `CSS`/`HTML`/`EJS` ter-escape & bebas XSS/raw `<%-`, serta pengemasan ZIP CRC-32).
- **UI Developer Panel, Overlay, Clipboard & Server Handoff API (`developer.ejs`, `developer-mode.css`, `developerPanel.js`, `developerOverlay.js`, `clipboardCopy.js`, `handoffController.js`, `shareController.js`, `apiRoutes.js`)**: Menambahkan UI inspector, redline SVG, copy API + fallback `execCommand`, serta `POST /api/projects/:slug/handoff` & `POST /api/share/frame/:documentId/handoff` (`preview` JSON / `application/zip` dengan `no-store`, `nosniff`, CSRF, share matrix, limit `10,000` node, & resolusi aset aman).
- **Verification**: `tests/stage18-developer-mode.test.js` **`7/7` PASS** (`1,302.39 ms`), full **`npm test` `311/311` PASS** (`56` file uji, **`36,415.99 ms`**), **`236` JS modules** lint clean, **`61/61` EJS views `CSP_CLEAN`**, `npm run db:check` `healthy: true`, `npx drizzle-kit check` PASS, `npm run db:storage-audit` `healthy: true`. Inspeksi visual browser tetap **`Pending`** (`NO_HEADLESS_BROWSER`).

---

## [0.15.0 / Stage 17] — Stage 17: Quality Assurance Audit, Regression & Stability Verification (2026-12-29) — `Approved`
*(Laporan Lengkap: [STAGE-17.md](../stages/STAGE-17.md); Handoff: [STAGE-17-HANDOFF.md](../stages/STAGE-17-HANDOFF.md); zero migrasi DB, zero dependensi baru)*
- **Perbaikan Defect `BUG-17-01` (`apps/web/views/pages/files.ejs`)**: Memperbaiki interpolasi raw `<%- ... data-folder-name="${crumb.name}" %>` menjadi `<%=` yang ter-escape dengan aman pada baris `175–186`, menutup risiko injeksi atribut DOM melalui nama folder berkarakter `"` atau `>`. Mengaudit statik **`60/60`** templat `.ejs` (`0` inline `style=`, `0` inline `on*=`, `0` raw `<%-` tidak aman).
- **Suite Integrasi & Regresi QA Penuh (`tests/stage17-qa-regression.test.js` — `6/6` PASS)**: Menguji `BUG-17-01` + higiene EJS; Skenario A–B (Inspector `cornerRadius`/`rotation`, Smart Guides snap & cleanup, nudge `1px`, multi Duplicate/Paste Here, stacking `DEC-010`, Undo/Redo, HTTP reload SQLite); Skenario C & Keamanan (penolakan SVG `<body` `400`, sanitasi SVG `201` + CSP `sandbox`, `409 ASSET_IN_USE`, isolasi User B `403`/`404`, CSRF/`Origin` `403`, hapus `200`); Skenario D–F (Prototype 1-flow-per-frame overwrite, per-frame scroll `vertical`, share `view`/`edit` matrix + collaborator `PUT` `200`, routing Stage 16.7 + error fallback, selective multi-page save & `409 REVISION_CONFLICT`); matriks lengkap shortcut & isolasi fokus ARIA/input/read-only (`keyboard.js`); serta stress `1,600`/`3,000` node (`28` mounted rows) + SQLite reload + isolasi rollback DDL migrasi (`SIMULATED_MIGRATION_ABORT`).
- **Verification**: Full **`npm test` `304/304` PASS** (`55` file uji, **`38,944.36 ms`**), **`224` JS modules** lint clean (`npm run lint`, `compile_applet`, `lint_applet`), `npm run db:check` `healthy: true` (`SQLite 3.54.1`, `4` migrasi, `7` tabel), `npx drizzle-kit check` PASS, `npm run db:storage-audit` `healthy: true`, warmed GC delta **`+45 KB`** (`1,600` node), live HTTP port `3000` terverifikasi (`no-store`, strict CSP, `nosniff`). Telemetri Chromium & inspeksi visual manual tetap **`Pending`** (`NO_HEADLESS_BROWSER`).

---

## [0.15.0 / Stage 16.7] — Stage 16.7: Product-Specific EJS View Separation (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Detail: [STAGE-16.7.md](../stages/STAGE-16.7.md); tanpa migrasi DB & dependensi baru)*
- **Pemisahan View Produk HF Frame & Ekstraksi Partial (`apps/web/views/pages/products/frame.ejs`, `apps/web/routes/webRoutes.js`, `apps/web/views/partials/workspace-{create-menu,explorer,modals,context-menus}.ejs`)**: Memisahkan `/files/frame/` (dan `/files/frame`) ke templat standalone `pages/products/frame.ejs` dengan 4 partial bersama lintas `files.ejs` dan `products/frame.ejs` tanpa placeholder produk masa depan, serta fallback error produk HF Frame ke `pages/products/frame`.
- **Verification**: `tests/stage16-7-product-view-separation.test.js` **`2/2` PASS**, full `npm test` **`298/298` PASS** (`33,256.17 ms`), **`223` JS modules** lint clean, `60/60` EJS views `CSP_CLEAN`, `npm run db:check` `healthy: true`, `npx drizzle-kit check` PASS, live HTTP route check PASS. Verifikasi visual manual **`Pending`**.

---

## [0.15.0 / Stage 16.6.1] — Stage 16.6.1: Smart Alignment Guides Visibility & Rendering Fix (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Parent: [STAGE-16.6.md](../stages/STAGE-16.6.md); detail: [STAGE-16.6.1.md](../stages/STAGE-16.6.1.md); tanpa `DEC` baru)*
- **Root Cause Utama**: `<svg data-smart-guides-overlay hidden>` (`canvas-viewport.ejs:47`) disembunyikan permanen oleh `reset.css:44` (`[hidden] { display: none !important; }`) dan `editor.css:1405` karena `smartGuidesOverlay.js` hanya mengubah properti expando `svgEl.hidden = false/true` tanpa memanggil `removeAttribute('hidden')` / `setAttribute('hidden', '')` (pada browser nyata, `SVGElement.hidden` tidak direfleksikan ke atribut DOM).
- **Perbaikan**: Menambahkan `setSvgHidden()` & `hasHiddenAttr()` (`removeAttribute('hidden')`/`setAttribute('hidden', '')`), `preserveAspectRatio="none"` + `viewBox` CSS pecahan akurat (`smartGuidesOverlay.js`, `canvas-viewport.ejs`), traversal sibling kedalaman >= 3 via `parentAncestorIds` (`smartGuides.js`), re-sync `smartGuidesOverlay` saat kamera berubah di `syncAllOverlays()` (`viewport.js`), dan `?rev=16.6.1` di seluruh rantai `index.ejs` → `app.js` → `viewport.js` → `selectionOverlay.js`/`smartGuidesOverlay.js`.
- **Verification**: `tests/stage16-6-1-guides-visibility.test.js` **`4/4` PASS** (strict W3C `SVGSVGElement` mock), full `npm test` **`296/296` PASS** (`36,315.43 ms`), **`222` JS modules** lint clean, `compile_applet` PASS, `npm run db:check` `healthy: true` (`4` migrations), `npx drizzle-kit check` PASS, live HTTP check `200 OK` (`Cache-Control: public, max-age=0, must-revalidate`), `CSP_CLEAN`. Verifikasi visual browser **`Pending`** (no Chromium/Playwright binary).

---

## [0.15.0 / Stage 16.6] — Stage 16.6: Alignment Guides & Precise Keyboard Nudging (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Parent: [STAGE-16.md](../stages/STAGE-16.md); detail: [STAGE-16.6.md](../stages/STAGE-16.6.md); catatan: rencana lama `16.6 Targeted Optimization` telah digabung ke Stage 16.5; dependency Stage 17 diperbarui ke `Stage 00–16.6`)*
- **Feature A — Improved Smart Alignment Guides (`smartGuides.js`, `smartGuidesOverlay.js`, `editor.css`, `selectionEngine.js`)**: Deduplikasi O(1) `Map` per `${axis}|${Math.round(cVal * 10)}` menggabungkan beberapa referensi bertumpuk menjadi 1 garis dengan `matchCount` dan `isViewportCenter`; rentang parent/viewport selalu mencakup objek bergerak melewati tepi parent; toleransi tie berskala zoom + tie-breaker deterministik `candidateId` pada `pickBestAxisSnap()` dan `buildGuidesForAxis()`; pembedaan visual `.is-axis-x` (`#ff3e7f`), `.is-axis-y` (`#ff7849`), `.is-center` (`1.5px`), dan `.is-viewport-center` (`#c084fc` dashed `4 3`) dengan pooling `<line>` SVG dan dirty-checked `data-guide-match`/`data-guide-center`; pembersihan `activeGuides` pada `select`, `selectMultiple`, `replace`, `add`, `remove`, `toggle`, dan `nudge`.
- **Feature B — Precise 1 px Keyboard Nudging & Focus Isolation (`keyboard.js`, `selectionOperations.js`)**: Mempertahankan nudge eksak `1 px` (`Shift+Arrow`: `10 px`), independen zoom, bebas snapping, multi-select/nested single-move, skip locked node/subtree, dan grouping Undo/Redo `400ms` Stage 10 (*return-to-origin cancellation* tetap utuh). Menambahkan isolasi fokus ARIA (`isArrowNavigationTarget`), deteksi overlay modal/menu terbuka yang memeriksa visibilitas ancestor (`hasOpenOverlayUI` + `isElementVisible`, mencegah inner `role="dialog"` pada backdrop `share-dialog` `hidden` memblokir nudge), guard `defaultPrevented`/`isSpacePanning`/`isTransforming()`, serta lookup read-only (`getReadonlyNodeSafe`).
- **Verification**: `tests/stage16-6-alignment-nudging.test.js` **`6/6` PASS**, 2 assertion kelas CSS pada `tests/stage16-5-guides-overlay-stability.test.js` diperbarui, full `npm test` **`292/292` PASS** (`34,033.08 ms`), **`221` JS modules** lint clean, `compile_applet` PASS, `npm run db:check` `healthy: true` (`4` migrations), `npx drizzle-kit check` PASS, `CSP_CLEAN`. Benchmark Large `1,600`: `smartGuides.compute` `0.019 ms` (`0.025` Stage 16.5), `singleDrag` `0.049 ms` (`0.060` Stage 16.5). Telemetri Chromium **`Unavailable`**; verifikasi visual manual **`Pending`**.

---

## [0.15.0 / Stage 16.5] — Stage 16.5: Performance, Optimization, Stability & Smart Alignment Guides (2026-12-29) — `Implementation Complete — Manual Visual Verification Pending`
*(Konsolidasi rencana lama Stage 16.5 Performance Audit, 16.6 Targeted Optimization, dan 16.7 Regression & Stability; parent: [STAGE-16.md](../stages/STAGE-16.md); detail: [STAGE-16.5.md](../stages/STAGE-16.5.md))*
- **Fix 1 — Selection Overlay & Dimension Label Layout**: Memisahkan dimension badge dari container `.selection-overlay` yang terotasi ke layer saudara non-interaktif `.selection-labels-layer` + `.selection-layer-label` (`overlayLayout.js`, `selectionOverlay.js`, `canvas-viewport.ejs`, `editor.css`), menghilangkan duplikasi label root frame terpilih di Canvas 2D (`pageRenderer.js`, `renderer.js`, `canvasEngine.js`), membulatkan dimensi (`237.34 × 256.15` → `237 × 256`), menjamin label horizontal di luar bounds, tidak menabrak rotate handle, viewport-clamped, dan terpadu pada multi-selection.
- **Fix 2 — Centered Item & Smart Alignment Guides**: Menambahkan mesin alignment & snapping terkontrol (`smartGuides.js`, opt-in `options.snap === true` dengan `viewport.js` mengirim `snap: !event?.altKey`) untuk parent center/edge, sibling edge/center (cap `120`), dan viewport center; overlay SVG pooled (`smartGuidesOverlay.js`) crisp pixel-aligned tanpa alokasi DOM per frame; kompatibel dengan single/multi-selection, nested frame, group, component/instance, unrotated edge resize, zoom/pan, dan Undo/Redo.
- **Targeted Optimizations & Memory Audit**: Zero-clone `serializeDocument()` (`2.3–3.8×` lebih cepat), `hitTestPage()` mask fast-path (`2.1–8.6×` lebih cepat miss @ `1,600` node), dan read-only selection drag path (`-31%` hingga `-41%` median `multiDrag` walau Smart Guides aktif). Audit memori `--expose-gc` 500 siklus @ `1,600` node: **`+96 KB`**, `activeGuides: 0`.
- **Verification**: `tests/stage16-5-guides-overlay-stability.test.js` **`7/7` PASS**, full `npm test` **`286/286` PASS** (`34,211.16 ms`), **`220` JS modules** lint clean, `compile_applet` PASS, `npm run db:check` `healthy: true` (`4` migrations), `npx drizzle-kit check` PASS, `CSP_CLEAN`. Telemetri Chromium **`Unavailable`**; verifikasi visual manual **`Pending`**.

---

## [0.15.0 / Stage 16.4] — Stage 16.4: Selection Duplication, Paste Here & Clipboard Priority (2026-12-29) — `Approved` *(konfirmasi visual pemilik tercatat 2026-12-29)*
- **Multi-Selection Duplication Fix**: Memperbaiki fungsi `duplicateSelection` pada `packages/editor-core/src/clipboard/clipboardOperations.js` sehingga menduplikasi seluruh layer yang terpilih secara serentak (bukan hanya layer aktif/pertama), mencegah double-duplication saat parent dan child sama-sama terpilih, mempertahankan parent-child relationship dan relasi multi-parent, menjaga stacking order visual sesuai `DEC-010`, menerapkan offset konsisten `+24px`, memindahkan seleksi aktif ke seluruh hasil duplikasi baru, dan membungkus seluruh operasi dalam 1 transaksi atomik Undo/Redo.
- **Copy & Paste Here**: Mengganti perilaku paste menjadi **`Paste Here`** (`packages/editor-core/src/clipboard/clipboardOperations.js`, `apps/web/public/js/editor/viewport.js`); menambahkan `computeClipboardBounds` untuk menghitung bounding box gabungan dan menempatkan titik tengahnya tepat pada koordinat kursor dokumen kanvas (`viewportToDocument`) dengan akurasi sub-piksel di seluruh tingkat zoom dan pan; menyediakan fallback titik tengah viewport (`getViewportCenterDocPoint`) saat kursor berada di luar kanvas; mempertahankan formasi spasial, aspect ratio, styles, typography, fills, strokes, serta referensi component/asset.
- **Context Menu Paste Here**: Memperbarui label menu konteks menjadi **`Paste Here`** (`context-menu.ejs`, `contextMenu.js`); membekukan koordinat klik kanan dokumen kanvas saat menu dibuka (`capturedPasteTargetDoc`) agar gerakan kursor memilih item menu tidak menggeser titik penempelan; menonaktifkan item menu saat clipboard internal kosong.
- **3-Tier Clipboard Priority & Blur Priority Reset**: Mengimplementasikan resolusi paste 3 tingkat pada `clipboard.js` & `keyboard.js`: Prioritas 1 (internal HF Frame vector clipboard saat `internalClipboardPriority === true`), Prioritas 2 (external system image data / screenshot via `imageImporter` Stage 14.8), Prioritas 3 (native text paste saat elemen teks/input fokus: input, textarea, select, contenteditable, inline rename, textEditor). Event `window.blur` secara otomatis mereset `internalClipboardPriority = false` sehingga tangkapan layar OS yang baru diambil tidak terhalang oleh copy canvas sebelumnya.
- **Verification**: `tests/stage16-4-duplication-clipboard.test.js` **`15/15` PASS**, full `npm test` **`279/279` PASS** (`37,925.55 ms`), **`215` JS modules** lint clean, `compile_applet` PASS, `npm run db:check` `healthy: true`, `npx drizzle-kit check` PASS. Detail: [STAGE-16.4.md](../stages/STAGE-16.4.md) (parent: [STAGE-16.md](../stages/STAGE-16.md)).

---

## [0.15.0 / Stage 14.8] — Stage 14.8: Image Import & Asset Placement (2026-12-29) — `Approved` *(konfirmasi visual pemilik tercatat 2026-12-29)*
- **Supported Image Formats & Validation**: Menambahkan kapabilitas impor gambar nyata untuk PNG, JPG/JPEG, WebP, dan SVG tersanitasi via file picker dan drag-and-drop OS ke Canvas; system clipboard paste mendukung data gambar biner (PNG, JPEG, WebP, GIF, dan string SVG). Validasi magic-byte biner di sisi klien dan server, pembacaan dimensi alami header (IHDR, SOF, VP8, screen descriptor, SVG viewBox/width/height), batas berkas `2 MiB`, serta penolakan payload rusak/kosong.
- **SVG Security & CSP Sandbox**: Sanitasi ketat tanpa dependensi baru (`packages/shared/src/svgSanitizer.js`) membersihkan null byte, HTML disguise, DTD / internal entity injection (`<!ENTITY xxe ...>`), tag eksekutabel (`script`, `foreignObject`, `iframe`, `object`, `embed`, `form`, `meta`, `link`, `base`), animasi berbahaya, inline event handlers `on*`, URI berisiko (`javascript:`, `vbscript:`, `data:image/svg+xml`, `http(s)://`), dan CSS berbahaya (`@import`, `expression()`, external `url()`). Server menyajikan SVG dengan header `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` dan `X-Content-Type-Options: nosniff`. Server thumbnail service tetap menolak rendering raster SVG.
- **Import Methods & Native Layer Placement**: Menyediakan tombol `Import` pada top bar (`topbar.ejs`, `toolbar.js`), menu `File > Import image...`, multi-file picker, dan drag-and-drop OS ke viewport kanvas (`viewport.js`, highlight `.is-file-drop-target`, koordinat `viewportToDocument`). Menghasilkan node native `RECTANGLE` dengan fill `IMAGE` (`scaleMode: 'FILL'`), dimensi dan aspect ratio alami, tata letak multi-image berdampingan non-tumpang-tindih (`imageImportOperations.js`), seleksi otomatis, dan 1 transaksi atomik Undo/Redo (`createInsertSubtreeCommand`).
- **Asset System Integration & Persistence**: Menggunakan kembali tabel `assets` dan `assetService.js` tanpa migrasi skema SQLite baru; menegakkan proteksi `409 ASSET_IN_USE` saat aset berelasi coba dihapus; mempertahankan isolasi kepemilikan antar-pengguna (`403`); dan menjaga persistensi reload dokumen serta autosave dengan penanganan konflik revisi.
- **Verification**: `tests/stage14-8-image-import.test.js` **`5/5` PASS**, full `npm test` **`279/279` PASS** (`37,925.55 ms`), **`215` JS modules** lint clean, `compile_applet` PASS, `npm run db:check` `healthy: true`, `npx drizzle-kit check` PASS. Detail: [STAGE-14.8.md](../stages/STAGE-14.8.md).

---

## [0.15.0 / Stage 16.3] — Stage 16.3: UI Virtualization & Document Persistence Optimization (2026-12-29) — `Approved` *(konfirmasi visual pemilik tercatat 2026-12-29)*
- Implementasi 4 area P2 ([STAGE-16.3.md](../stages/STAGE-16.3.md)) dengan nol migrasi DB dan nol dependensi baru: virtualisasi fixed-height Layers Panel (`layersPanel.js`, `editor.css` depth `7..12`), dirty-page SQLite persistence transaksional server-side (`projectService.js`), konsolidasi query lintas session `INNER JOIN`/trash `GROUP BY`/admin `LEFT JOIN` + reuse data per-request (`authService.js`, `middleware/auth.js`, `projectController.js`, `shareController.js`, `adminService.js`, `webRoutes.js`), dan pembaruan DOM inkremental Inspector/Dropdown (`getSharedPropertyStates`, reuse opsi/stop/chip, skip drag tick).
- **Verification**: `npm test` **`263/263` PASS** (`36,385.78 ms`, incl. `stage16-3` `6/6` + updated `stage16-2:519` & `layers-panel:510-528`), **`208` JS modules** lint clean, `compile_applet` PASS, `npm run db:check` `healthy: true`, `npx drizzle-kit check` PASS. Telemetri browser Chromium **`Unavailable`**; verifikasi visual manual **`Pending`**.

---

## [0.15.0 / Stage 16.2] — Stage 16.2: Performance Optimization Implementation (2026-12-29) — `Approved`
- Implementasi optimasi P0/P1 ([STAGE-16.2.md](../stages/STAGE-16.2.md), checklist manual: [STAGE-16.2-VERIFICATION.md](../stages/STAGE-16.2-VERIFICATION.md)) dengan nol migrasi DB dan nol dependensi baru: read-only tree cache & component index (`storeCache.js`), single hit-test & `rAF` coalescing (`prototypePreview.js`/`prototypePlayer.js`), viewport culling, cached `CanvasPattern` grid, `WeakMap` text measurer cache, SVG/overlay pooling (`selectionOverlay.js`, `vectorOverlay.js`, `prototypeOverlay.js`, `viewport.js`), route-scoped CSS (`cssScope` + `share-player.css`), zero-dependency Brotli/gzip compression (`compression.js`, `Vary: Accept-Encoding`, weak `ETag`/`304`, `?v=`-gated `immutable`, `no-store` privat/API/doc/share, CSP utuh), dan 80-row SSR layer cap (`layersPanel.js` hydration).
- **Verification**: `npm test` **`257/257` PASS** (`37,618.25 ms`), **`206` JS modules** lint clean, `compile_applet` PASS, `npm run db:check` `healthy: true`, `npx drizzle-kit check` PASS. Disetujui pemilik sebelum Stage 16.3.

---

## [0.15.0 / Stage 16.1] — Stage 16.1: Performance Audit & Baseline Benchmark (2026-12-28) — `Audit Complete — Zero Runtime Code Modified`
- *(Dokumentasi Audit Saja — Nol Modifikasi Runtime, Skema DB, maupun Dependensi)*: Menyelesaikan audit performa menyeluruh dan benchmark baseline terisolasi ([STAGE-16.md](../stages/STAGE-16.md), [STAGE-16.1.md](../stages/STAGE-16.1.md)) untuk Canvas Editor, Prototype System, Asset Delivery (`111` ESM modules / `1,326,596` B, `18` CSS `<link>` / `205,093` B, `max-age=0`, tanpa kompresi), SSR Express/EJS (Editor Large **`4,061,312` B** / `224.932 ms`), dan SQLite (`Put /document` **`195.190 ms`** Large).
- Mengklasifikasikan **`3` Critical** (`PERF-C1` `getNodeTree()` `structuredClone` per frame, `PERF-C2` Prototype Preview 4× hover hit-testing `78.474 ms` Large, `PERF-C3` `O(N)` unindexed `findMainComponentByIdInStore`), **`6` High**, **`5` Medium**, dan **`3` Low** bottlenecks dengan rekomendasi terprioritas P0–P3 untuk milestone berikutnya **`Stage 16.2 — Performance Optimization Implementation`**.
- **Verification**: `npm test` **`252/252` PASS** (`34,471.60 ms`), **`203` JS modules** lint clean, `npm run db:check` PASS (`storage/hf-studio.db`, `4` migrations, `7` tables), `drizzle-kit check` PASS. Status Stage 15/15.8/15.9 tetap **`Implementation Complete — Manual Visual Verification Pending`**; metrik browser live dicatat **`Unavailable`** (`NO_HEADLESS_BROWSER`).

---

## [0.15.0 / Stage 15.9] — Stage 15.9: Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement (2026-12-28) — `Implementation Complete — Manual Visual Verification Pending`
- Memperbarui panel Prototype (`prototypePanel.js`, `prototype.ejs`, `editor.css`): empty selection menampilkan daftar `Flows` klik-untuk-navigasi (`search:navigate` + seleksi frame) dengan `Interaction` & `Preferences` tersembunyi via `setElHidden`, sedangkan seleksi Frame/layer menampilkan `Flow starting point` milik enclosing frame (`.proto-flows-list:empty` tanpa placeholder teks, input+dropdown `.proto-flow-row` sejajar).
- Menambahkan per-frame **Preferences → Scroll overflow** (`No scrolling`, `Horizontal`, `Vertical`, `Both directions`) khusus `FRAME` di `prototypeOperations.js`, `prototypePanel.js`, `prototypePreview.js`, dan `prototypePlayer.js` (`/share/proto/:uuid`) menggunakan `node.metadata.prototypeScroll`, `computeFrameScrollBounds()` via `childIds`, Undo/Redo (`PROTOTYPE_CHANGE`), serta wheel scrolling `{ passive: false }` tersinkron dengan pointer hit-testing.
- Menegakkan aturan **1 frame = 1 flow** (`getDocumentFlows()`, `createPrototypeFlow()`, `updatePrototypeFlow()`): membuat atau memindahkan flow ke sebuah frame menimpa flow lama pada frame tujuan (`replacedFlows`), memangkas `openFlowDescriptionIds`, menjaga sinkronisasi UI `flow-start-edit`, dan pulih atomik via Undo/Redo.
- **Verification**: **`tests/stage15-proto-export-share.test.js` `9/9` PASS** (`2903.627535ms`), **`tests/stage15-prototype-system.test.js` `7/7` PASS** (`1722.298979ms`), **`npm test` `252/252` PASS** (`0` fail, `33884.206759ms`), `compile_applet` PASS, **`203` JS modules** lint clean, `db:check` PASS (`storage/hf-studio.db`, `4` migrations, `7` tables), `drizzle-kit check` PASS, dan **automated headless Chromium verification PASS** (`0` console/page/HTTP `>=400` errors; wheel player live pada `/share/proto/:uuid`, wheel modal preview terverifikasi statik + unit test). Verifikasi visual manual oleh pemilik tetap **`PENDING`**. Detail: [STAGE-15.9.md](../stages/STAGE-15.9.md) (parent: [STAGE-15.md](../stages/STAGE-15.md)).

---

## [0.15.0 / Stage 15.8] — Stage 15.8: Prototype Connection Handle Visibility & Overlay Stabilization (2026-12-28) — `Implementation Complete — Manual Visual Verification Pending`
- Memperbaiki akar masalah handle koneksi yang tidak terlihat pada `apps/web/public/js/editor/prototypeOverlay.js`: `svgEl.hidden = !active` tidak menghapus atribut DOM `hidden` pada `SVGSVGElement`, sehingga aturan `[hidden] { display: none !important; }` terus menyembunyikan overlay. Diganti dengan `setHidden(el, shouldHide)` yang mengelola atribut `hidden`, menyinkronkan `aria-hidden`, dan mencerminkan `.hidden`.
- Menyinkronkan SVG `viewBox` ke `canvasEngine.getViewport()`, menggeser offset horizontal handle ke `handleVp.x + 16` agar bebas dari resize handle timur, menambahkan tracking hover Frame (`hoveredFrameId` termasuk halaman `>24` Frame), memoles kontras `.is-selected`/`.is-hovered` di `apps/web/public/css/editor.css`, dan menambahkan regression test di `tests/stage15-prototype-system.test.js`.
- **Verification**: **`tests/stage15-prototype-system.test.js` `7/7` PASS** (`1823.368847ms`), **`npm test` `250/250` PASS** (`0` fail, `33667.237278ms`), `compile_applet` PASS, **`203` JS modules** lint clean, `db:check` PASS (`storage/hf-studio.db`, `4` migrations, `7` tables), dan **automated headless Chromium verification PASS** (`0` console/page/HTTP `>=400` errors). Verifikasi visual manual oleh pemilik proyek tetap **`PENDING`**. Detail: [STAGE-15.8.md](../stages/STAGE-15.8.md) (parent: [STAGE-15.md](../stages/STAGE-15.md)).

---

## [0.15.0 / Stage 15] — Stage 15: HF Frame Prototyping, Export & Sharing System (2026-12-28) — `Implementation Complete — Manual Visual Verification Pending`
- Menambahkan **Interactive Prototyping** (Design/Prototype mode, SVG Frame noodles + drag-to-connect `+`, triggers `on_click`/`on_drag`/`while_hovering`/`while_pressing`, actions `navigate_to`/`open_overlay`/`close_overlay`/`back`/`scroll_to`/`open_external_link`, transitions tanpa Smart Animate, multiple flows & fullscreen isolated preview).
- Menambahkan **Design Export** (`PNG`, `JPEG`, `SVG`, `PDF` 1.4 raster JPEG) dengan scale (`1x`/`2x`/`3x`/custom `0.25–4`), custom dimensions, transparency/background, multi-config, safe filenames, dan server endpoints (`POST /api/projects/:slug/export`, `POST /api/share/frame/:documentId/export` w/ `16mb` JSON parser).
- Menambahkan **Document Sharing** (owner Share dialog, server-authoritative `metadata_json._share`, zero DB migrations, `private`/`link` × `view`/`edit`, `/share/view/frame/:uuid` & `/share/edit/frame/:uuid`, closed account system).
- **Verification**: **`tests/stage15-proto-export-share.test.js` `4/4` PASS** (`2066.646099ms`), **`npm test` `240/240` PASS** (`0` fail, `33287.356255ms`), `compile_applet` PASS, **`200` JS modules** lint clean, `db:check` healthy (`storage/hf-studio.db`, `4` migrations, `7` tables), `drizzle-kit check` fine, live HTTP `PASS`; **manual browser visual inspection `PENDING` (`NO_HEADLESS_BROWSER`)**. Detail: [STAGE-15.md](../stages/STAGE-15.md).

---

## [0.15.0 / Stage 14.7] — Stage 14.7: HF Frame Unified Sidebar Search (2026-12-28) — `Approved`
- Mengganti filter halaman minimal lama di sidebar kiri **HF Frame** menjadi **Unified Sidebar Search** full-width sesuai referensi Figma UI3: klik ikon Search mengaktifkan Search Mode (Search → tombol Settings `#ico-settings` aktif sebagai pemicu menu Find options, `+` → `X`, Pages & Layers disembunyikan sementara tanpa merusak state, tanpa baris `[All v]` terpisah), serta dropdown `#sidebar-search-filter-menu` berisi `✓ Find` (tanpa Replace), 8 kategori (`All`, `Text`, `Frame / Group`, `Component`, `Instance`, `Image`, `Shape`, `Other` dengan `#ico-shape-filter` & `#ico-check` di gutter kiri), dan opsi **`Match case`** + **`Whole words`**, disertai chip filter aktif (`[data-sidebar-search-chips]`) yang dapat dihapus langsung.
- Menambahkan dukungan `matchCase` & `wholeWords` (Unicode regex boundary) di pure read-only cross-page search engine (`packages/editor-core/src/search/sidebarSearch.js`) & DI controller (`apps/web/public/js/components/sidebarSearch.js`), `layersPanel.revealLayer()`, dan `viewport.navigateViewportToTarget()` (`search:navigate`) yang menavigasi halaman, membuka parent terlipat, memilih node (non-mutasi pada locked/hidden), serta memusatkan kamera Canvas tanpa memicu revision atau autosave.
- **Verification**: **`tests/stage14-7-sidebar-search.test.js` `4/4` PASS** (`2454.672021ms`), **`npm test` `236/236` PASS** (`0` fail, `35529.949028ms`), `compile_applet` PASS, **`188` JS modules** lint clean, `db:check` healthy (`storage/hf-studio.db`, `4` migrations, `7` tables), `drizzle-kit check` fine, EJS CSP audit `0/52` inline attrs, live HTTP `PASS`; **manual browser visual inspection `PENDING` (`NO_HEADLESS_BROWSER`)**. Detail: [STAGE-14.7.md](../stages/STAGE-14.7.md).

---

## [0.15.0 / Stage 14.6] — Stage 14.6: Unified Product Filter Dropdown (2026-12-28) — `Implementation Complete — Manual Visual Verification Pending`
- Menghapus baris filter horizontal `ws-product-filter-bar` di atas `/files` dan menggantinya dengan satu dropdown UI3 dark-neutral **`Product Filter`** (`workspace-product-filter`, memakai controller global `dropdown.js`) di sebelah kiri `Alphabetical` dan `Grid`/`List` dalam `.ws-toolbar` (`[Product Filter ▼] [Alphabetical ▼] [Grid] [List]`).
- Ke-6 opsi berurutan (`All Projects`, `HF Frame` dengan emblem `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`, `HF Cut`–`HF Doc` `Coming Soon`) tetap dapat dipilih untuk filtering `/files?product=<id>` dan menjaga parameter `layout`, `sort`, dan `q` (termasuk perbaikan reset `q`), sementara route `/files/{cut,deck,sketch,doc}/` tetap menampilkan panel Coming Soon jujur.
- **Verification**: **`npm test` `232/232` PASS** (`0` fail, `32237.52481ms`), `compile_applet` PASS, `185` JS modules lint clean, `db:check` healthy (`storage/hf-studio.db`, `4` migrations), `drizzle-kit check` fine, live HTTP `PASS`; **manual browser visual inspection `PENDING` (`NO_HEADLESS_BROWSER`)**. Detail: [STAGE-14.6.md](../stages/STAGE-14.6.md).

---

## [0.15.0 / Stage 14.5] — Stage 14.5: Workspace Simplification & Unified Create Menu (2026-12-28) — `Implementation Complete — Manual Visual Verification Pending`
- Menghapus hanya bagian navigasi sidebar `Products` (menjaga `All Projects`, `Recent`, `Trash`, dan `Folders`), menggabungkan tombol `+ New Folder` & `+ New Project` menjadi satu dropdown **`+ Create`** (`HF Frame` tersedia w/ emblem aktual, `HF Cut`–`HF Doc` disabled `Coming Soon`, separator, `Folder`, tanpa `Import` fiktif; memakai `dropdown.js`), serta rebrand penuh `/admin/*` dan halaman error `403`/`404` ke **HF Studio** (`/assets/hf-studio-logo.png`, shortcut `All Projects`).
- **Verification**: `228/228` tests verified, `compile_applet` PASS, `184` JS modules lint clean, `db:check` healthy, `drizzle-kit check` fine, live HTTP `PASS`; **manual browser visual inspection `PENDING` (`NO_HEADLESS_BROWSER`)**. Detail: [STAGE-14.5.md](../stages/STAGE-14.5.md).

---

## [0.15.0 / Stage 14.4] — Stage 14.4: Unified Multi-Product Files Workspace (2026-12-28) — `Implementation Complete — Manual Visual Verification Pending`
- Evolusi `/files` menjadi **All Projects** workspace terpadu platform **HF Studio** (`/assets/hf-studio-logo.png`, sidebar `Workspace views` vs `Products`, hub-only filter bar `ws-product-filter-bar`), route khusus **`/files/frame/`** (koeksisten aman sebelum `/files/frame/:uuid`), dan route *Coming Soon* jujur (`/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/` tanpa editor/daftar/kontrol buat palsu).
- Registry terpusat `packages/shared/src/products.js`, penyimpanan `documents.metadata_json.product` (nol migrasi DB; proyek lama otomatis terselesaikan ke `'frame'`, tanpa klasifikasi dari judul, terlindung dari manipulasi autosave, tersalin saat duplikasi), validasi `400 INVALID_PRODUCT` / `PRODUCT_NOT_AVAILABLE`, serta penggantian ikon SVG generik **HF Frame** dengan `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` di kartu Grid, baris List (`Type: HF Frame`), header, `/files/new`, dan Live Search.
- **Verification**: **`223/223` tests PASS** (`35373.913324ms`), `compile_applet` PASS, `183` JS modules lint clean, `db:check` healthy (`storage/hf-studio.db`, `4` migrations), `drizzle-kit check` fine, live HTTP `PASS`; **manual browser visual inspection `PENDING` (`NO_HEADLESS_BROWSER`)**. Detail: [STAGE-14.4.md](../stages/STAGE-14.4.md).

---

## [0.15.0 / Stage 14.3] — Stage 14.3: HF Studio Foundation & Full Rebranding (2026-12-28) — `Implementation Complete — Manual Visual Verification Pending`
- Memisahkan merek umbrella **HF Studio** (`/`, `/assets/hf-studio-logo.png`) dan editor **HF Frame** (`/files/frame/:uuid`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`); produk masa depan (`HF Deck`, `HF Sketch`, `HF Doc`, `HF Cut`) berlabel `Coming soon`.
- Migrasi aman DB aktif `storage/hf-fig.db` → `storage/hf-studio.db` (`SHA-256` backup `c10994910fed871ed44e080c63f81548f3710dd326af111b5dc8d0610bc270bb`, arsip legacy di `storage/backups/legacy-hf-fig-db/`, zero edit migrasi `0000`–`0003`), `HF_STUDIO_*` env vars + fallback legacy, migrasi identifier internal (`hf_studio_*`, `hf-frame-*`, `about-hf-frame`), redirect `302` kompatibilitas `/files/design/:uuid` & `/files/project/:slug`, dan redesign landing page anti-AI-slop.
- **Verification**: **`219/219` tests PASS** (`28386.30401ms`), `compile_applet` PASS, `181` JS modules lint clean, `db:check` healthy, `drizzle-kit check` fine, live HTTP `PASS`; **manual browser visual inspection `PENDING` (`NO_HEADLESS_BROWSER`)**. Detail: [STAGE-14.3.md](../stages/STAGE-14.3.md).

---

## [0.15.0 / Stage 14.2] — Stage 14.2: Workspace UX Refinement (2026-12-28) — `Ready for Review`
- Penyempurnaan manajemen halaman (search, add, inline rename, two-pass duplicate, safe cross-page detach delete, DnD reorder), context-sensitive Right Inspector, penataan left rail (`Files`, `Agent`, `HTML`), dan tombol Collapse All Layers pada halaman aktif (`219/219` tests PASS, `180` JS modules). Detail: [STAGE-14.2.md](../stages/STAGE-14.2.md).

---

## [0.14.0 / Stage 14.1] — Stage 14.1: Component Lifecycle Bug Fix & Figma-Aligned Layers / Inspector UI (2026-12-28) — `Approved`
### Fixed & Changed
- **Main Component Delete `Serialize error` Fix & Atomic Rollback**: Menambahkan `inspectLayerDeletionImpact()`, `deleteLayersSafely()` (atomik dengan rollback, materialisasi cross-page & nested instance menjadi `FRAME` independen, dan pemangkasan stale `overrides.nodes` saat menghapus child Main), `isValidOverridePathInStore()`, validasi ketat `validateComponentReferences()`, serta restorasi Undo 2-pass pada `restoreSubtreeSnapshots()`.
- **Figma-Aligned UI3 Layers, Modal & Contextual Inspector**: Menghapus `.sidebar-components-section` (`data-components-list`) sehingga Components (`#ico-component`) & Instances (`#ico-instance`) menyatu langsung di Layers; menambahkan modal konfirmasi UI3 Dark (`Detach Instances & Delete` / `Cancel`); membuat Right Inspector kontektual (`Page Background` hanya pada empty selection, `[data-action="comp-create-header"]`, `[data-section-id="component"]` di bawah `Position`, chip override yang terbaca); menyelaraskan Context Menu & sinkronisasi sidebar pada `page:changed`.
- **Verification**: **`214/214` tests PASS** (`tests/stage14-1-component-lifecycle.test.js` + `tests/stage14-components.test.js`), `compile_applet` PASS, **`178` modul JS bersih**, `drizzle-kit check` PASS, DB aktif `healthy: true`, `db:storage-audit` healthy, `ZERO_CSP_VIOLATIONS`. **Stage 14 & 14.1 berstatus `READY FOR REVIEW`; Stage 15–19 belum dimulai.**

---

## [0.14.0 / Stage 14] — Stage 14: Component System (2026-12-28) — `Ready for Review`
- Implementasi model Reference+Overrides+Virtual Resolution (`COMPONENT`/`INSTANCE`, `packages/document-engine/src/components.js`), operasi transaksional `componentOperations.js`, ekspansi virtual Canvas Engine (`❖`/`◇`, `expandTreeInstances`, `DEC-010` hit-test, thumbnail), Component Inspector (`inspector/component.ejs`, `componentInspector.js`), pintasan `Ctrl/Cmd+Alt+K` / `Ctrl/Cmd+Alt+B`, cross-page `cloneProjectRecord()` remapping, serta guard `409 ASSET_IN_USE` untuk asset override (`209/209` tests PASS, `177` JS modules, zero DB migration).

---

## [0.13.0 / Stage 13 + 13.1] — Advanced Graphics & Pen Tool Draft Lifecycle Fix (2026-12-28) — `Approved`
- Implementasi `@hf-fig/graphics-engine` (Bézier Pen Tool & vector path editing, Boolean planar ops `UNION`/`SUBTRACT`/`INTERSECT`/`EXCLUDE`, sibling masking `DEC-010`, gradien Linear/Radial multi-stop, & `IMAGE` fills dengan proteksi `409 ASSET_IN_USE`), plus perbaikan Stage 13.1 finalisasi draft Pen valid saat pindah tool `V`/page/autosave tanpa double-commit (`200/200` tests PASS).

---

## [0.12.0 / Stage 12.4] — Stage 12.4: Storage Cleanup, Reconciliation & Workspace Error Handling (2026-12-28) — `Approved`
### Added
- **Storage Audit & Safe Orphan Reconciliation CLI (`maintenance.js`, `scripts/db-maintenance.js`, `package.json`)**: `auditStorageConsistency()` (read-only deteksi orphan assets/thumbnails, dangling refs, missing files, invalid/traversal/backslash/absolute/protected `.db` paths, `symlink_escape`), `reconcileStorageOrphans()` (default dry-run, `--confirm-reconcile`, quarantine manifest di luar `backups/`, guard race-condition), `restoreQuarantinedFiles()`, dan npm scripts `db:storage-audit` / `db:storage-reconcile`.
- **UI3 Inline Workspace & Modal Error Alerts (`site.css`, `files.ejs`)**: Alert inline `.site-alert--error` dengan `aria-live="assertive"`, tombol recovery (`Try Again`, `Back to All Files`), dan `[data-modal-error]` pada seluruh 6 modal workspace.
- **Suite Uji Stage 12.4 (`tests/stage12-4-storage-error-handling.test.js`)**: 5 suite uji SSR/redirect, modal/form recovery, storage audit, reconciliation/race/quarantine-restore, dan CLI confirmation guard.
### Changed
- **SSR Error Handling & Canonical Subfolder Redirects (`webRoutes.js`)**: Sanitasi pesan aman tanpa SQL/stack/path, preservasi HTTP 4xx/5xx & konteks folder aktif, fix redirect trash/delete subfolder tetap di parent, serta `sanitizePreservedSearch()` menjaga urutan query param asli (`?q=`/`?sort=`/`?layout=`/valid `?from=`).
- **Form & Modal Recovery (`files.js`) & Post-Commit Cleanup (`projectService.js`, `thumbnailService.js`, `adminService.js`)**: Pemulihan `formSubmitting`/modal across 4xx/5xx/network/timeout/invalid-JSON/close/`invalid`/`pageshow`, retry terbatas `EBUSY`/`EPERM`/`EAGAIN` + logging terstruktur, dan penghapusan `catch {}` diam-diam di `adminService.js`.
- **Verification**: **`176/176` tests PASS (`28843.14ms`)**, `compile_applet` PASS, **`157` modul JS bersih**, `drizzle-kit check` PASS, DB aktif `healthy: true` (`4` migrasi, `7` tabel, `integrity: ok`, `fk: 0`), `db:storage-audit` healthy, backup SHA-256 cocok. **Stage 12.4 berstatus `READY FOR REVIEW`; Stage 13–19 belum dimulai.**

---

## [0.12.0 / Stage 12.3] — Stage 12.3: Explorer UX, Search Scope & Batch Parity (2026-12-28) — `Approved`
### Added
- **Scoped Workspace Live Search & Hierarchy Helpers (`projectService.js`, `projectController.js`, `webRoutes.js`, `workspace-sidebar.ejs`, `workspaceSearch.js`)**: Penambahan `buildHierarchicalFolders()`, `buildSidebarFolderSummaryList()`, dan `searchWorkspace()` untuk pemisahan ketat Active (`all`/`recent`/`folder`, `is_trashed = 0`) vs Trash (`trash`, `is_trashed = 1` + subtree Trash), isolasi `user_id`, read-only tanpa mutasi `last_opened_at`/`updated_at`, serta tautan aman untuk project Trash ke `/files/trash*`.
- **Suite Uji Stage 12.3 (`tests/stage12-3-explorer-search-batch.test.js`)**: 6 suite uji unit/integration/security/frontend/CSP (`171/171` total test PASS).
### Changed
- **Explorer UX, Mixed Batch Move & Dynamic DOM Sync (`files.ejs`, `files.js`, `site.css`, `projectService.js`)**: Mengaktifkan aksi batch `Move` campuran folder+project ke `POST /api/folders/move` dengan pelestarian `metadata_json._thumbnail`, perbaikan child-before-parent `restoreTrashBatch`, pintasan `Shift+Click`, `Ctrl/Cmd+A`, dan `F2`, `reconcileSidebarFolderTreeAndSelects` untuk sinkronisasi dinamis tree/empty-state & 3 modal `<select>` berindentasi, serta indikator loading/recovery batch `data-ws-batch-busy`.
- **Verification**: **`171/171` tests PASS (`27596.10ms`)**, `compile_applet` PASS, **`156` modul JS bersih**, `drizzle-kit check` fine, DB aktif `healthy: true` (`4` migrasi, `7` tabel), backup SHA-256 cocok. **Stage 12.3 berstatus `READY FOR REVIEW`; Stage 12.4 belum dimulai.**

---

## [0.12.0 / Stage 12.2] — Stage 12.2: Project Thumbnail Generation & Preview (2026-12-28) — `Approved`
### Added
- **Isolated Canvas Thumbnail Renderer & Async Scheduler (`thumbnailRenderer.js`, `thumbnailGenerator.js`, `app.js`)**: Render thumbnail `640×400` (`16:10`, WebP `0.82` + PNG fallback ≤ `512 KiB`) dari snapshot JSON terisolasi via `isolatedEngine.getNodeTree()` + `renderPageTree()`, dengan debounce `2400ms` pasca `doc:autosaved`, cooldown `1500ms`, single-flight + `AbortController`, dan pembersihan `pagehide`.
- **Protected Server Thumbnail API & Cleanup (`thumbnailService.js`, `thumbnailController.js`, `apiRoutes.js`, `projectService.js`, `adminService.js`)**: Endpoint `PUT/GET /api/projects/:slug/thumbnail` dengan auth/CSRF/Origin, owner-only `user_id`, magic-byte check (`image/webp`/`image/png`, SVG `415`), guard `409 STALE_THUMBNAIL_REVISION` persisten lewat `metadata_json._thumbnail` tanpa migrasi baru dan tanpa mengubah `revision`/`updated_at`/`last_opened_at`, penyembunyian `thumbnailPath`, reset pada duplicate, serta delete-after-commit pada replacement & delete/purge.
- **Workspace Grid Previews & Test Suite (`files.ejs`, `files.js`, `site.css`, `tests/stage12-2-thumbnails.test.js`)**: Tampilan `<img>` nyata dengan fallback SVG CSP-safe pada Grid View dan 7 suite uji otomatis.
- **Verification**: **`165/165` tests PASS (`35248.55ms`)**, `compile_applet` PASS, **`155` modul JS bersih**, `drizzle-kit check` fine, DB aktif `integrity_check: ok` (`4` migrasi), backup SHA-256 cocok. **Stage 12.2 berstatus `READY FOR REVIEW`; Stage 12.3–12.4 belum dimulai.**

---

## [0.12.0 / Stage 12.1] — Stage 12.1: File Lifecycle Consistency, Inline Rename & Audit Parity (2026-12-28) — `Approved`
- Konsistensi 6 operasi lifecycle tunggal, pemisahan *content revision* vs *metadata mutation*, preservasi judul/folder saat autosave (`saveProjectDocument()`), paritas `audit_logs` + `*_forced`, cleanup aset legacy `user_id IS NULL`, konsistensi `page_<uuid>`, dan inline rename editor topbar (`158/158` tests PASS; disetujui pemilik proyek).

---

## [0.12.0 / Stage 11.2] — Stage 11.2: Baseline Acceptance & Finalization (2026-12-28) — `Approved`
### Added
- **Keputusan Baseline Baru (Opsi B / `DEC-022` — Diterima)**: Database aktif `/app/applet/storage/hf-fig.db` (`1` admin, `0` sessions/folders/docs/pages/assets, `2` audit logs, `4` migrasi `0000`–`0003`) diterima sebagai baseline baru HF Fig pasca-audit Stage 11.1 (bukan restore historical snapshot `2/2/6/6` yang tidak terbawa saat fork/materialisasi ulang).
- **Cakupan Uji Asset API (13 Skenario, `tests/stage11-database-persistence.test.js`)**: Auth `401`, CSRF `403`, Origin mismatch `403`, `mustChangePassword` `403`, boundary tepat `2 MiB` / `2 MiB + 1`, payload kosong `400`, konflik `mimeType` vs `dataUriMime` `400`, traversal backslash Windows, `storagePath` disembunyikan pada `GET` list, otorisasi legacy `user_id = NULL`, simulasi gagal insert rollback unlink, dan simulasi gagal delete menjaga file disk.
- **Dokumentasi Persistent Storage Self-Hosted**: Panduan pemisahan volume `HF_FIG_DB_PATH`/`HF_FIG_STORAGE_DIR`, backup eksternal terjadwal, verifikasi checksum, dan prosedur recovery di `docs/DATABASE.md` & `docs/FULL/FULL-DATABASE.md`.
### Fixed
- `apps/server/src/services/assetService.js`: Tolak konflik `mimeType` vs `dataUriMime` (`400 ASSET_MIME_MISMATCH`).
- `apps/server/src/storage/paths.js`: Tolak karakter `\` di `resolveSafeStoragePath()`.
- **Verification & Approval**: **`151/151` tests PASS (`25450.91ms`)**, `compile_applet` PASS, **`149` modul JS bersih**, `drizzle-kit check` fine, DB aktif `healthy: true` (`4` migrasi, `7` tabel), backup SHA-256 terverifikasi (`7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`). **Stage 11 disetujui secara eksplisit (`APPROVED`); Stage 12 `Planned` (belum dimulai).**

---

## [0.12.0 / Stage 11] — Stage 11: Database & Persistence Extensions (2026-12-28) — `Approved`
### Added
- **Database Maintenance & Backup CLI (`apps/server/src/database/maintenance.js`, `scripts/db-maintenance.js`)**: `inspectDatabaseHealth()`, `pruneExpiredSessions()`, `createDatabaseBackup()` (online `.backup()` + SHA-256 manifest), `verifyDatabaseBackup()`, dan `restoreDatabaseBackup()` (safety backup pra-restore). Scripts baru di `package.json`: `db:check`, `db:backup` (`version` tetap `0.12.0`).
- **Incremental Index Migration (`database/migrations/0003_stage11_persistence_indexes.sql`, `database/schema/index.js`)**: 3 indeks non-destruktif (`documents_user_trashed_folder_idx`, `documents_user_trashed_opened_idx`, `assets_storage_path_idx`). Backup pra-Stage-11 terverifikasi: `storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db` (`176128` bytes, SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`).
- **Protected Asset Service & APIs (`apps/server/src/services/assetService.js`, `assetController.js`, `apiRoutes.js`)**: Endpoint `GET /api/projects/:slug/assets`, `POST /api/projects/:slug/assets`, dan `DELETE /api/assets/:id` dengan auth/CSRF, batas `2 MiB`, allowlist MIME ketat (`PNG`/`JPEG`/`WebP`/`GIF`), penolakan SVG (`415`), validasi magic-bytes, UUID disk filename via `resolveSafeStoragePath`, `storagePath` disembunyikan, atomik disk→DB rollback, reference-counted delete, dan audit log `asset_uploaded`/`asset_deleted`.
- **Suite Uji Stage 11 (`tests/stage11-database-persistence.test.js`)**: 4 suite uji upgrade `0000`→`0003`, backup/verify/tamper/restore/prune, persistence hardening, dan protected asset APIs.
### Changed
- **Persistence Hardening (`apps/server/src/services/projectService.js`)**: `CORRUPT_PAGE_DATA` guard saat clone, persistensi atomik fallback 0-page di `getProjectForEditor()`, pre-check `409 PAGE_ID_CONFLICT`, preservasi `pages.created_at`, normalisasi hex `backgroundColor` & `metadata`, serta transaksi atomik `renameProject()`/`moveProject()`.
- **Test Stability (`tests/stage10-11-landing-page.test.js`)**: Perbaikan decode entitas HTML `&amp;` saat membaca password sementara hasil render EJS.
- **Verification**: **`150/150` tests PASS (`25294.61ms`)**, **`149` modul JS bersih**, `compile_applet` PASS, `drizzle-kit check` fine, DB aktif `healthy: true` (`SQLite 3.54.1`, `4` migrasi, `7` tabel, `integrity_check: ok`, `foreignKeyViolations: []`). Stage 10.11 ditandai `Approved`; Stage 11 kini berstatus **`Approved`**.

---

## [0.12.0 / Stage 10.11] — Stage 10.11: Landing Page Redesign (`STAGE-10.11`, 2026-12-28) — `Approved`
### Added
- **Dedicated Landing Stylesheet & Progressive JS (`apps/web/public/css/landing.css`, `apps/web/public/js/pages/landing.js`)**: Isolasi seluruh styling landing page di bawah `.lp-*` selaras token UI3 Dark `--hf-fig-*` (`1120px`/`960px`/`768px`/`560px`, `overflow-x: clip`, `text-wrap: balance`, `prefers-reduced-motion`). JS progressive enhancement eksklusif `/` untuk mobile drawer, 4-tab keyboard-navigable Product Showcase, smooth anchor scroll, dan `IntersectionObserver` subtle reveal.
- **Suite Uji Stage 10.11 (`tests/stage10-11-landing-page.test.js`)**: 3 suite uji guest render, SEO/OG/Twitter/JSON-LD, isolasi CSS/JS, anchor, copyright dinamis, post-setup `/setup` hiding, authenticated `GET /` redirect, `/admin` RBAC, dan `prefers-reduced-motion`.
### Changed
- **Public Landing Redesign (`apps/web/views/pages/landing.ejs`, `apps/web/views/layouts/head.ejs`, `apps/server/src/controllers/authController.js`, `apps/web/public/css/site.css`)**: 3-zone header + mobile drawer, Hero + UI3 Dark editor window preview, 4-tab Product Showcase (`Editor Workspace`, `Canvas & Shapes`, `Properties Inspector`, `Files Workspace`), asymmetric bento Capabilities (`#capabilities`), 4-step Workflow (`#workflow`), Self-Hosted Foundation (`#architecture`/`#deployment`), Closing CTA, dan footer copyright dinamis. Menghapus aturan lama `.landing-*` dari `site.css`.
- **Verification**: **`146/146` tests PASS (`18949.72ms`)**, `145` modul JS bersih, `compile_applet` PASS, `drizzle-kit check` fine, SQLite `integrity_check: 'ok'` / `foreign_key_check: []`. Stage 10.10 ditandai `Approved`; **Stage 10.11 berstatus `Ready for Review`**.

*(Ringkasan Stage 10.6–10.10 yang kini `Approved`: Routing & Identity Stabilization, URL Fragment Cleanup, Refresh Preservation Audit, Account & Global Dropdowns, Files Workspace UX + Cascading Folder Trash + Folder Tree + Sort, Admin Console UI Alignment, serta Files Workspace Multi-Select + Drag & Drop + Batch Context Menus + Canonical UUID URLs. Lihat rincian lengkap di [docs/CHANGELOG.md](../CHANGELOG.md).)*

---

## [0.12.0] — Stage 10.5: Multi-User Auth, Admin Management, File Workspace & Public Landing (`STAGE-10.5`, 2026-12-27) — `Approved`
### Added
- Skema multi-user SQLite (`0001_overrated_husk.sql`): tabel `users`, `user_sessions`, `folders`, `audit_logs`, plus ownership/slug/revision/trash/metadata di `documents`, `pages`, `assets` (backup pra-migrasi: `./storage/hf-fig.db.stage10.bak`).
- Autentikasi & keamanan server (`scrypt`, HTTP-only session cookie, `X-CSRF-Token`/`_csrf` + `Origin`, strict CSP `script-src 'self'`, rate limiter `429`, POST-only `/logout`, proteksi last-admin atomik, CLI `scripts/bootstrap-admin.js`).
- Public landing page independen HF Fig (`/`), setup admin awal (`/setup` terkunci permanen setelah admin pertama + migrasi dokumen legacy), workspace `/files*`, `/files/project/:slug` dengan autosave `700ms` single-flight & `409 REVISION_CONFLICT`, protected `/api/assets/:id`, dan `/admin*` console.
- Suite uji `tests/stage10-5-auth-admin.test.js`, `tests/stage10-5-files-autosave.test.js`, dan `tests/helpers/testServer.js` (`92/92` test lulus, `132` modul JS bersih, `drizzle-kit check` fine, `integrity_check: ok`). Stage 10 ditandai `Approved`; Stage 10.5 kemudian disetujui (`Approved`).

---

## [0.11.0] — Stage 10: Undo / Redo System (`STAGE-10`, 2026-12-27) — `Approved`
### Added
- Transactional command history murni (`packages/editor-core/src/history/`, `DEC-019`) dengan `maxEntries = 100`, nested transactions, pure `merge()` nudge coalescing, loss-less subtree & metadata restore, Topbar Undo/Redo buttons, dan `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` / `Ctrl+Y`.

---

## [0.10.0] — Stage 09: Text Engine (`STAGE-09`, 2026-12-27) — `Approved`
### Added
- **Pure Text Engine (`packages/text-engine/src/`)**: Modul ES murni bebas DOM/Canvas (`constants`, `validation`, `textFormatting`, `textModel`, `textMetrics`, `textLayout`, `textOperations`, `textSerialization`, `index`) dengan fallback font stack aman (9 keluarga), bobot `100–900`, cache LRU (`createTextMeasurementCache`), pembungkusan baris/paragraf terpusat (`width`/`height`/`none`), serta serialisasi `serializeTextNodeData`/`deserializeTextNodeData`.
- **Inline DOM Text Editor (`apps/web/public/js/editor/textEditor.js`, `canvas-viewport.ejs`)**: Overlay DOM sejajar zoom/pan/rotasi (`textOps` DI), menekan ulang glyph Canvas via `editingTextNodeId`, memisahkan `Ctrl/Cmd+A` & `Enter`/`Shift+Enter`, commit `Ctrl/Cmd+Enter`/blur, dan kebijakan `Escape` (`create` hapus node baru; `edit` pulihkan isi & nama pra-edit).
- **Right Inspector Typography & Formatting (`typography.ejs`, `text-format.ejs`, `dimensions.ejs`, `fill.ejs`, `inspector.js`)**: Kontrol langsung Font Family/Size/Weight/Style, Line Height, Letter Spacing, Paragraph Spacing, Horizontal/Vertical Align, Decoration, Transform, Auto Resize, & Fill Opacity lengkap dengan horizontal Pointer Lock scrubbing, multi-select `Mixed`, dan visibilitas `[data-text-only-*]`.
- **Test Suites Stage 09 (`tests/text-{engine,rendering,editor,persistence}.test.js`)**: Verifikasi `78/78` lulus penuh, **`104` modul JS bersih**, SQLite `integrity_check: ok`, live HTTP `200 OK` (`STAGE-09`).
### Changed
- Integrasi `node.text` di Document Engine (`validation.js`, `engine.js`, `serialization.js`, `initialDocument.js`), aktivasi tool `'text'` (`T`), Canvas renderer (`renderTextNode`), transisi `autoResize` pada `resizeOperation.js` & `propertyOperations.js`, serta live sync `.layer-label` di `layersPanel.js`. Stage 08 ditandai `Approved`; **Stage 09 berstatus `Ready for Review`**.

---

## [0.9.3] — Stage 08.2: Visible Cursor Edge Wrapping (`STAGE-08`, 2026-12-27) — `Ready for Review`
### Added
- **Visible Virtual Scrub Cursor (`apps/web/views/components/scrub-cursor.ejs`, `index.ejs`, `inputs.css`)**: Elemen cursor virtual SVG `24×24` (`#hf-fig-scrub-cursor[data-scrub-cursor]`, `position: fixed`, `pointer-events: none !important`, hotspot `(12, 12)`, nol inline `style=`/`on*=`).
### Changed
- **Edge-Wrapping Saat Pointer Lock (`apps/web/public/js/components/inspector.js`)**: Cursor virtual tetap terlihat mulus selama scrubbing tanpa berkedip dan tanpa tampil bersamaan dengan cursor native (`body.is-scrubbing-virtual` saat `'locked'`, `body.is-scrubbing-x` dengan cursor virtual tersembunyi saat `'fallback'`). `wrapViewportX(virtualX + movementX, viewportWidth)` membungkus posisi dari tepi kanan ke kiri dan kiri ke kanan di seluruh 8 properti (`X`, `Y`, `R`, `W`, `H`, `Corner Radius`, `Opacity`, `Stroke Width`) tanpa lompatan nilai atau double counting; `domUnsubscribers` memastikan `destroy()` melepas seluruh listener elemen DOM.
- Verifikasi: **`71/71` test lulus (`4645.82ms`)**, `compile_applet` PASS, **`90` modul JS bersih**, SQLite `integrity_check: ok`, live HTTP **`10/10` `200 OK`** (`hasScrubCursor=true`, `wrapViewportX=true`, `is-scrubbing-virtual=true`). Stage 08 tetap **`Ready for Review`**.

---

## [0.9.2] — Stage 08.1: Continuous Numeric Scrubbing via Pointer Lock (`STAGE-08`, 2026-12-27) — `Ready for Review`
### Changed
- **Continuous Unbounded Scrubbing (`apps/web/public/js/components/inspector.js`)**: Mengganti batas `clientX - startClientX` menjadi **Pointer Lock API** (`requestPointerLock()` + akumulasi horizontal `movementX` pada `document` `mousemove`, mengabaikan `clientX` dan `movementY`) untuk semua 8 numeric scrubber (`X`, `Y`, `R`, `W`, `H`, `Corner Radius`, `Opacity`, `Stroke Width` `0.5`), lengkap dengan `Shift` `5×` & snapshot rollback.
- **Lifecycle & Graceful Fallback**: Cleanup penuh pada `pointerup`, `mouseup`, `Escape` (termasuk `pointerlockchange` saat browser menahan tombol `Escape`), `pointercancel`, `window.blur`, `visibilitychange`, transisi workspace/page, `destroy()`, dan fast-click async lock resolution. Fallback otomatis ke `setPointerCapture` + incremental `clientX` jika Pointer Lock ditolak (`pointerlockerror`/Promise reject/sandbox iframe).
- Verifikasi: **`71/71` test lulus (`4080.34ms`)**, `compile_applet` PASS, **`90` modul JS bersih**, SQLite `integrity_check: ok`, live HTTP `10/10` `200 OK` (`inspector.js` menyajikan `requestPointerLock`/`exitPointerLock`/`movementX`). Stage 08 tetap **`Ready for Review`**.

---

## [0.9.1] — Stage 08 Bug Fix & Refinement: Horizontal Scrubbing, Shared Aspect Ratio Lock & Container Rotation (`STAGE-08`, 2026-12-27) — `Ready for Review`
### Fixed
- **BUG A — Horizontal-Only Numeric Scrubbing**: Semua 8 input numerik (`X`, `Y`, `R`, `W`, `H`, `Corner Radius`, `Opacity`, `Stroke Width` sensitivitas `0.5`) kini memakai scrubbing **horizontal murni** (`data-scrub-axis="x"`, `ew-resize`, `deltaX`, `deltaY` diabaikan). Menghapus `.prop-scrub-y`/`body.is-scrubbing-y` dan memperbaiki nilai awal scrub `Mixed` via `propertyOps.getNodeProperty`.
- **BUG B — Aspect Ratio Lock pada Canvas Resize**: State dipindah ke `state.aspectRatioLocked` (`state.js`) dan diteruskan `viewport.js` → `selectionEngine.js` → `resizeOperation.js` (`computeAspectLockedLocalRect()`). Ke-8 handle (`nw|n|ne|e|se|s|sw|w`), node berotasi, dan multi-select AABB menjaga rasio serta anchor lawan tetap terkunci; editing endpoint Line/Arrow tetap utuh.
- **BUG C — Rotasi Container dari Inspector**: `applyPropertyUpdate(..., 'rotation', ...)` di `propertyOperations.js` mengorbitkan seluruh turunan tidak terkunci `FRAME`/`SECTION`/`GROUP` secara kaku mengelilingi pivot tengah container (paritas penuh dengan `rotateOperation.js`, deduplikasi leluhur `rootEditableTargets`, nol double-rotation).
- Verifikasi: **`70/70` test lulus (`3410.45ms`)**, `compile_applet` PASS, **`90` modul JS bersih**, SQLite `integrity_check: ok`, live HTTP `10/10` `200 OK` (`scrubAxisX=8`, `scrubAxisY=0`). Stage 08 tetap **`Ready for Review`**.

---

## [0.9.0] — Stage 08: Properties Panel (Right Inspector) (`STAGE-08`, 2026-12-27) — `Ready for Review`
### Added
- Engine properti murni `packages/editor-core/src/properties/propertyOperations.js` (`DEC-014`, diekspor via `@hf-fig/editor-core`): kompatibilitas per tipe node (`supportsProperty`), parsing/validasi numerik & hex ketat, resolusi multi-selection `Mixed` (`getSharedPropertyState`), snapshot reversibel (`capturePropertySnapshot`/`restorePropertySnapshot`), kalkulasi scrubber (`computeScrubbedValue`), serta `applyPropertyUpdate()` dengan propagasi turunan container dan sinkronisasi `LINE`/`Arrow` `normalizedPoints` → `points`.
- Label scrub drag `W` (horizontal `ew-resize`) dan `H` (vertikal `ns-resize`) dengan `Shift` `5×`, `setPointerCapture`, rollback `Escape`/`pointercancel`/`lostpointercapture`/`window.blur`, serta toggle aspect-ratio lock (`data-action="toggle-aspect-lock"`).
- Seksi `Stroke` interaktif penuh (color picker, checkbox visibility `Show`, width numerik `>= 0`).
- Suite uji `tests/properties-panel.test.js` (`68/68` total lulus, `90` modul JS bersih, `integrity_check: ok`).
### Changed
- Upgrade EJS/CSS Right Inspector (`position.ejs`, `dimensions.ejs`, `appearance.ejs`, `fill.ejs`, `stroke.ejs`, `input.ejs`, `color-control.ejs`, `inputs.css`, `color-picker.css`) dengan status `.is-mixed`, `.is-disabled`, `.is-incompatible`, `.is-scrubbing`, tanpa inline `style=`/`on*=`.
- Controller `inspector.js` berbasis Dependency Injection (`{ state, bus, propertyOps, getActivePage, getSelectedNodes }` dari `app.js`), emit `node:preview-updated` tanpa rebuild Layers Panel, batasan `clip-content` hanya untuk `FRAME`, perbaikan parsing `opacity`, dan sinkronisasi `STAGE-08`. Stage 07 ditandai `Approved`; **Stage 08 berstatus `Ready for Review`**.

---

## [0.8.2] — Stage 07 Final UX Refinement: Custom SVG Resize Cursor (`STAGE-07`, 2026-12-27) — `Ready for Review`
### Added
- Sistem custom SVG cursor kontinu rotasi-sadar `packages/editor-core/src/selection/cursorSystem.js` (`CURSOR_SIZE = 24`, `CURSOR_HOTSPOT = { x: 12, y: 12 }`, `getResizeCursorAngle`, `buildResizeCursorSvg`, `buildRotateCursorSvg`, `buildSvgCursorValue`, `getCustomResizeCursor`, `getCustomRotateCursor`, `getCustomHandleCursor`, `clearCustomCursorCache`), diekspor melalui `@hf-fig/editor-core`.
- Suite uji regresi `tests/stage07-custom-cursor.test.js` (`59/59` total lulus, `88` modul JS bersih, `integrity_check: ok`).
### Changed
- Menghapus deklarasi statis cursor OS dari `.selection-handle.*` dan `.selection-rotate-handle` di `editor.css`; `selectionOverlay.js` & `viewport.js` menjadi sumber tunggal cursor custom SVG (termasuk rotasi live cursor saat drag rotasi dan pembersihan cursor saat `pointerup`/`Escape`/`pointercancel`/`lostpointercapture`/`blur`/`destroy`/`workspace:layout-changed` idle).
- Line & Arrow Endpoint Editing (`[data-endpoint-handle="start|end"]`, `move` cursor), geometri resize, dan `DEC-010` dipertahankan penuh. Stage 07 tetap **`Ready for Review`**.

---

## [0.8.1] — Stage 07 UX Refinement: Resize Cursor & Line/Arrow Endpoint Editing (`STAGE-07`, 2026-12-27) — `Ready for Review`
### Fixed
- Rotation-aware resize handle cursors via `getResizeHandleCursor(handle, rotationDeg)` dan `getHandleCursor(...)` (`packages/editor-core/src/selection/selectionBounds.js`), sinkronisasi dinamis `style.cursor` di `selectionOverlay.js`, serta persistensi cursor selama drag melalui `.is-dragging-cursor` / `--hf-fig-active-cursor` (`viewport.js` + `editor.css`) dengan pembersihan penuh pada commit/cancel/blur/lostpointercapture/destroy. Geometri resize tidak diubah.
### Added
- Operasi editing endpoint murni `packages/editor-core/src/selection/endpointOperation.js` memakai ulang `metadata.normalizedPoints` & `metadata.points`, terintegrasi dengan `SELECTION_MODES.ENDPOINT` dan `selectionEngine.js` (`isSingleLineSelected`, `getEndpointPositions`, `startEndpointEdit`, `updateEndpointEdit`, `endEndpointEdit`, `cancelEndpointEdit`, rollback `cancelActiveTransforms`).
- Layer khusus `.selection-endpoints-layer` dengan tombol `[data-endpoint-handle="start"]` dan `[data-endpoint-handle="end"]` di luar `.selection-overlay` (`canvas-viewport.ejs`, tanpa inline `style=`/`on*=`), indikator ujung panah `.is-arrow-end`, `.selection-overlay.is-line-selected`, badge `length · angle°`, `Shift` snap `15°`, serta integrasi pointer penuh di `viewport.js`.
- Suite uji `tests/stage07-ux-refinement.test.js` (`54/54` total lulus, `86` modul JS bersih, `integrity_check: ok`). Stage 07 tetap **`Ready for Review`** (Stage 08 belum dimulai).

---

## [0.8.0] — Stage 07: Shapes & Drawing Tools (`STAGE-07`, 2026-12-27) — `Ready for Review`
### Added
- Engine menggambar murni `packages/editor-core/src/drawing/drawingOperations.js` (diekspor melalui `packages/editor-core/src/index.js`): `DRAWING_TOOL_IDS`, `DEFAULT_MIN_DRAW_SIZE = 4`, `LINE_SNAP_STEP_DEG = 15`, `isDrawingTool()`, `computeDrawnGeometry()` (`Shift` 1:1 / snap `15°`, `Alt` center-origin, drag terbalik, `normalizedPoints`), `isValidDrawnGeometry()`, `getNextDrawnLayerName()`, `buildDrawnNodeInput()` (`index: 0` sesuai `DEC-010`), `buildDraftPreviewNode()`, dan state machine `createDrawingSession()` (guard anti-duplikasi commit & rollback).
- Registrasi node container `NODE_TYPES.SECTION` (`isContainer: true, isCanvasNode: true`) di `packages/document-engine/src/constants.js` & `SUPPORTED_NODE_TYPES.SECTION` di `packages/canvas-engine/src/constants.js`.
- `renderSectionShape()`, `resolveLinePolyline()`, dan `drawArrowHead()` di `packages/canvas-engine/src/shapeRenderer.js`, label root `SECTION` di `pageRenderer.js`, serta API transient live preview `setDraftNode()`/`getDraftNode()` di `renderer.js` & `canvasEngine.js`.
- Suite uji `tests/drawing-tools.test.js` (`44/44` total lulus, `84` modul JS bersih).
### Changed
- `packages/shared/src/tools.js`: mengaktifkan `frame`, `section`, `rectangle`, `ellipse`, `line`, `arrow` (`status: 'active'`); menjaga `pen`, `text`, `comment` sebagai `'placeholder'` (tepat 11 tool kanonikal).
- `packages/canvas-engine/src/hitTest.js`: mendukung `normalizedPoints` dan `points` pada `LINE` & `Arrow` di segala arah drag dan setelah resize.
- `apps/web/public/js/editor/viewport.js`: mengintegrasikan gestur menggambar, live preview, cancel/blur/Escape rollback, auto-select node baru, `layer:structure-changed` (`action: 'create'`), dan kembali ke `move`.
- `apps/web/public/js/components/layersPanel.js`: mendukung `SECTION` sebagai container dan refresh otomatis pada `action === 'create'`.
- `apps/web/public/css/editor.css`: `cursor: crosshair` saat drawing tool aktif; relokasi tombol tunggal `toggle-workspace` sejajar header `File` dan popup floating gelap saat collapsed.
- Sinkronisasi label `STAGE-07` pada `workspaceService.js`, `webRoutes.js`, `index.ejs`, `topbar.ejs`, `toolbar.js`, dan `tests/app-regression.test.js`.
- **Runtime Policy**: `Node.js v22.24.0` aktif (`npm 10.9.9`, `better-sqlite3 13.2.0`). `Node.js v26.15.1 LTS` dicatat sebagai **PENDING RUNTIME MIGRATION** (diblokir read-only container Google AI Studio). Stage 08 belum dimulai.

---

## [0.7.2] — Workspace Collapse Control Simplification (`STAGE-06.5`, 2026-12-27) — `Approved`
### Changed
- Menyederhanakan kontrol collapse menjadi **tepat 1 tombol utama** di Top Bar (`apps/web/views/partials/topbar.ejs`, `data-action="toggle-workspace"`, `aria-controls="left-nav-panel left-sidebar-panel right-inspector-panel"`, `aria-expanded`, `Ctrl/Cmd+\`).
- Menjadikan `state.workspaceCollapsed` satu-satunya state collapse (`sidebarCollapsed` & `sidebar:toggle-collapse` dihapus).
- Menambahkan simbol `#ico-sidebar-expand` di `svg-sprite.ejs`, sinkronisasi ikon `#ico-sidebar` ↔ `#ico-sidebar-expand`, dan refresh tooltip live (`tooltip:refresh` di `tooltip.js`, `app.js`, `workspaceLayout.js`).
- Memperbarui `tests/navigation-toolbar.test.js` dan `tests/workspace-panels.test.js` (`38/38` lulus, `82` modul JS bersih, live HTTP `toggleWorkspaceCount: 1`, `toggleSidebarCount: 0`).
### Removed
- Menghapus 2 tombol collapse duplikat: 3 tombol `toggle-sidebar` pada header tab `File`/`Agent`/`HTML to Design` (`left-sidebar.ejs`) dan footer tombol `toggle-sidebar` pada rail kiri (`tool-rail.ejs`), beserta `.left-nav-footer` (`editor.css`), binding `collapseButtons` (`sidebar.js`), dan cabang `action === 'toggle-sidebar'` (`toolbar.js`).

---

## [0.7.1] — Workspace Panel System & Bottom Toolbar Improvement (`STAGE-06.5`, 2026-12-27) — `Ready for Review`
### Added
- Controller tata letak workspace terpadu `apps/web/public/js/core/workspaceLayout.js` (`DEC-013`): toggle tunggal semantik di topbar (`data-action="toggle-workspace"`, `aria-expanded`, `Ctrl/Cmd+\`) yang menyembunyikan rail, sidebar, resizer, dan right inspector sekaligus sembari mempertahankan lebar tersimpan, posisi/zoom kamera, dan seleksi aktif.
- Handle resizer vertikal independen (`role="separator"`, `aria-orientation="vertical"`, `tabindex="0"`) di kiri (`180–420px`, default `240`) dan kanan (`200–420px`, default `244`) dengan persistensi `localStorage` independen (`hf-fig.workspace.panels`, tanpa perubahan skema SQLite), clamping `MIN_CANVAS_WIDTH = 320`, rollback `pointercancel`/`lostpointercapture`/`window.blur`, reset double-click, dan resize keyboard (`±16px`, `Shift ±48px`, `Home`/`End`).
- Pengelompokan 6 grup toolbar `TOOLBAR_GROUPS` (`selection`, `containers`, `shapes`, `pen`, `text`, `comment`), `getToolbarGroupForTool()`, dan `computeToolbarGroupOverflowSplit()` di `packages/shared/src/tools.js` untuk tepat **11 tool aktual** (tanpa tool fiktif `scale`/`pencil`).
- Template menu dropdown grup root-level `apps/web/views/components/bottom-toolbar-group-menu.ejs`, simbol `#ico-check` di `svg-sprite.ejs`, dan suite uji `tests/workspace-panels.test.js` (`38/38` total lulus).
### Changed
- `apps/web/public/js/components/bottomToolbar.js` ditulis ulang sebagai controller DI (`initBottomToolbar({ state, bus, toolsModule })`) dengan split-button chevron, sinkronisasi ikon/label/tooltip/shortcut tombol utama grup, menu `#bottom-toolbar-group-menu` & `#bottom-toolbar-overflow-menu` (`position: fixed`, terbuka ke atas di luar `<main>`), `#ico-check`, tag `Preview`, capture-phase `pointerdown` dismissal, `Escape` focus restore, dan navigasi keyboard `Arrow`/`Home`/`End`.
- `sidebar.js` & `toolbar.js` menyatukan seluruh tombol/menu collapse ke `workspace:toggle-collapse`; `viewport.js` merespons `workspace:layout-changed` tanpa mereset kamera; `keyboard.js` menjaga `ArrowLeft`/`ArrowRight` pada `role="separator"` agar tidak memicu canvas nudge.
- `topbar.ejs` (toggle workspace + perbaikan pill usang `Stage 04` → `Stage 06`), `index.ejs`, `bottom-toolbar.ejs`, `canvas-viewport.ejs`, `right-inspector.ejs`, `webRoutes.js`, `layout.css`, `editor.css`, dan `tests/navigation-toolbar.test.js` diperbarui. Stage 06 `Approved`; `STAGE-06.5` `Ready for Review` (Stage 07 belum dimulai).
### Fixed
- Memperbaiki bug koersi `Number(null) === 0` pada `clampPanelWidth()` dengan menolak `null`, `undefined`, `boolean`, dan string kosong secara eksplisit.

---

## [0.7.0] — Stage 06: Layers Panel (2026-12-27) — `Approved`
### Added
- Helper murni framework-agnostic `packages/editor-core/src/layers/layerOperations.js` (impor relatif `constants.js`): `getAncestorIds`, `isAncestorLocked`, `isEffectivelyLocked`, `isAncestorHidden`, `isEffectivelyHidden`, `isDescendantOf`, `validateLayerName`, `computeLayerDropPlan`, dan `executeLayerDrop` (`DEC-012`).
- Controller DI `apps/web/public/js/components/layersPanel.js`: hierarki `role="tree"`/`treeitem` (`DEC-010` revised), expand/collapse lokal (`state.expandedIds`), sync seleksi tanpa emit redundan, inline rename (`dblclick`/`F2`/`Enter`/`Escape`/`blur`), toggle visibility/lock (`#ico-eye-off`/`#ico-unlock` + pewarisan ancestor tanpa mutasi flag anak), HTML5 drag-and-drop reorder & reparent valid (`before`/`after`/`inside`/`invalid`), duplicate subtree offset `16,16`, delete dengan cleanup `expandedIds`/seleksi, navigasi keyboard tree lengkap, dan `destroy()`.
- `renameNode(store, nodeId, name)` di `packages/document-engine/src/engine.js` (diekspor di `index.js`).
- Simbol SVG `#ico-eye-off` & `#ico-unlock` di `svg-sprite.ejs`, class `.menu-item-danger` di `menus.css`, dan style state tree/drag/rename/`depth 0..12` di `editor.css`.
- Suite uji `tests/layers-panel.test.js` (6 grup, mencakup seluruh 14 area wajib Stage 06) — total **`34/34` lulus**.
### Changed
- `duplicateNode()` di `packages/document-engine/src/engine.js` ikut menggeser descendant container (`offsetChildren !== false`) agar konsisten dengan koordinat absolut HF Fig.
- `selectionState.js`, `marqueeSelection.js`, dan `viewport.js` menegakkan pewarisan ancestor locked/hidden tanpa memutasi flag anak; `viewport.js` & `inspector.js` mendengarkan `layer:renamed`, `layer:updated`, dan `layer:structure-changed`.
- `sidebar.js` mendelegasikan seluruh logika Layers ke `initLayersPanel()` via DI (`getActivePage`, `getNodeIconId`, `layerOps`).
- `contextMenu.js` & `context-menu.ejs` mengaktifkan aksi nyata (`Rename layer`, `Duplicate`, `Delete` multi-select, `Hide/Show`, `Lock/Unlock`) dengan preservasi multi-seleksi; `keyboard.js` menambah `Ctrl/Cmd+D`, `F2`, dan `Delete`/`Backspace`.
- `left-sidebar.ejs`, `index.ejs`, `webRoutes.js`, `workspaceService.js`, `toolbar.js`, dan `tests/app-regression.test.js` disinkronkan ke `STAGE-06`. Stage 05 `Approved`; Stage 06 `Ready for Review` (Stage 07 belum dimulai).

---

## [0.6.1] — Stage 05 Bug Fix & Stabilization (2026-12-27) — `Approved (with Stage 05)`
### Fixed
- **Bug A (Frame Rotation Double/N× Transform)**: `packages/canvas-engine/src/nodeRenderer.js` kini merender geometri node dalam rotasi sendiri, mengunci clip `FRAME.metadata.clipContent` pada ruang terotasi, lalu melakukan un-rotate kembali ke koordinat dokumen absolut sebelum merender anak (`DEC-010` revised tetap utuh). `rotateOperation.js` melacak `primaryRotation` agar `Shift` snap sudut absolut `15°` pada single Frame/Group; `marqueeSelection.js` memakai poligon OBB + `getNodeAABB()` untuk Frame terotasi ber-`clipContent`.
- **Bug B (Context Menu Tidak Tertutup)**: `apps/web/public/js/components/contextMenu.js` beralih dari `mousedown` ke capture-phase `pointerdown` (tidak terblokir `event.preventDefault()` di `viewport.js`), ditambah handler `Escape` level `document`, `Tab`, klik kanan di luar area, `window` `blur`/`resize`, dan sinkronisasi `state.openMenu`.
- **Bug C (Drag & Pointer Lifecycle)**: `apps/web/public/js/editor/viewport.js` menunda `setPointerCapture` hingga gestur valid, menambah guard `event.ctrlKey`, membersihkan gestur usang, mencegah `pending-move` saat `Shift+Click` melakukan deselect, dan menambah cleanup `lostpointercapture`/`window.blur`. `pan.js` menambah cleanup `pointercancel`/`blur`; `sidebar.js` melewati `syncLayersTree()` penuh pada tick `move:update`/`resize:update`/`rotate:update`.
### Added
- Regression tests `tests/selection-engine.test.js` (affine-matrix nested Frame/Group/clipContent parity, zoom/pan drag `50%`/`100%`/`200%`) & `tests/app-regression.test.js` (integration test mock-DOM `initContextMenu` + kontrak `viewport.js`/`nodeRenderer.js`) — **`28/28` lulus**.

---

## [0.6.0] — Stage 05: Selection Engine (2026-12-27) — `Ready for Review`
### Added
- Selection Engine modular framework-agnostic di `packages/editor-core/src/` (`transformMath`, `selectionBounds`, `selectionState`, `selectionOperations`, `marqueeSelection`, `moveOperation`, `resizeOperation`, `rotateOperation`, `selectionEngine`) tanpa ketergantungan DOM/Canvas/Express/EJS (`DEC-011`).
- Renderer overlay seleksi aman DOM (`apps/web/public/js/editor/selectionOverlay.js`), 8 handle resize (`nw|n|ne|e|se|s|sw|w`), rotation handle & stem, outline member multi-select (`.is-primary`), badge ukuran/sudut, dan marquee box.
- Suite tes lengkap `tests/selection-engine.test.js` (`24/24` total subtest lulus).
### Changed
- `state.js` mendelegasikan `selectedLayerId` ke `state.selectionEngine` sebagai satu sumber kebenaran.
- `viewport.js` memakai Pointer Events + `setPointerCapture`/`pointercancel`/`Escape` rollback, `Shift+Click` toggle, non-collapsing drag multi-select, marquee intersection clip-aware, 8-handle rotation-aware resize, dan pivot rotate (`Shift` 15° snap).
- `keyboard.js` menambah nudge `Arrow` (`1`) / `Shift+Arrow` (`10`) dan cancel transform `Escape`.
- `sidebar.js` menampilkan highlight primary/secondary & `Shift+Click`; `inspector.js` menghitung nilai tunggal, kosong (`Page Properties`), dan shared/`Mixed` untuk multi-select (`Clip content` indeterminate saat mixed).
- Stage `STAGE-05` disinkronkan di server, web route, EJS, toolbar, dan `tests/app-regression.test.js`. Stage 04 `Approved`; Stage 05 `Ready for Review` (Stage 06 belum dimulai).

---

## [0.5.4] — Left Navigation Redesign & Bottom Toolbar Completion (2026-12-27)
### Added
- Registry tool kanonis `packages/shared/src/tools.js` (`EDITOR_TOOLS`, `EDITOR_TOOL_GROUPS`, `matchToolShortcut`, `computeToolbarOverflowSplit`).
- Navigasi utama vertikal kiri 3 tab (`File`, `Agent`, `HTML to Design`) dengan dukungan keyboard vertikal WAI-ARIA (`tabs.js`), auto-expand sidebar saat klik tab, dan empty states jujur tanpa mock API/importer.
- Popover overflow toolbar root-level (`bottom-toolbar-overflow.ejs` + `bottomToolbar.js`) yang selalu terbuka ke **atas**, scrollable, bebas clipping `overflow: hidden`, dan otomatis menghitung ulang saat resize / collapse sidebar.
- Suite tes baru `tests/navigation-toolbar.test.js` (`17/17` total subtest lulus).
### Changed
- `left-sidebar.ejs` difokuskan ke tab `File` (`Pages` & `Layers` collapsible dari Document Engine), `Agent`, dan `HTML to Design`.
- `bottom-toolbar.ejs` diperluas ke seluruh 11 tool aktual terkelompok + `More` overflow trigger; `toolbar.js` & `keyboard.js` memakai satu sumber state & registry `@hf-fig/shared`.
- Status **Stage 04** tetap `Ready for Review` (Stage 05 belum dimulai).

---

## [0.5.3] — Stage 04 Final Correction: Layer Stacking Order (`index 0` Frontmost) (2026-12-27)
### Changed
- Membalik **traversal sibling saja** pada `pageRenderer.js` dan `nodeRenderer.js` (`length - 1` → `0`, parent sebelum children) sehingga **index `0` (layer paling atas di panel Layers) dirender TERAKHIR / tampil paling depan** dan **index terakhir dirender PERTAMA / tampil paling belakang**, tanpa mengubah urutan data Document Engine (`DEC-010` revised).
- Memperbarui `hitTest.js` menjadi **front-to-back (`0` → `length - 1`)**, children sebelum parent, menghormati `visible !== false` dan `FRAME.clipContent`.
- Menyesuaikan urutan sibling contoh dokumen bawaan `Noktura` (`initialDocument.js`: `navGroup`, `heroFrame` curve/orb, `featureCard`) agar teks/tombol tampil di atas latar belakang buram.
- Memperbarui regression tests `tests/canvas-engine.test.js` (`14/14` subtest lulus). Status **Stage 04** tetap `Ready for Review`.

---

## [0.5.2] — Stage 04 Draft: Layer Ordering & `reorderNode()` (2026-12-27, *stacking rule superseded by 0.5.3*)
### Added
- `reorderNode(nodeId, targetIndex)` pada `packages/document-engine/src/engine.js` (memakai helper `reorderInList()` bersama `moveNode()`, clamped `[0, length - 1]`, diekspor dari `index.js`) beserta unit test di `tests/document-engine.test.js`.
- Dua suite regression stacking order awal di `tests/canvas-engine.test.js` (diperbarui pada `[0.5.3]` ke aturan final).
### Changed
- Draft awal mendokumentasikan traversal maju; **digantikan sepenuhnya oleh `[0.5.3]` (`DEC-010` revised)**.

---

## [0.5.1] — Full Technical Rebranding: Figmi → HF Fig (2026-12-27)
### Changed
- Migrasi penuh pengenal teknis lama di `16` file CSS (`--figmi-*` → `--hf-fig-*`, `.figmi-*` → `.hf-fig-*`), `11` file EJS (`figmi-*` → `hf-fig-*`, termasuk `figmi-modal-title` → `hf-fig-modal-title`), dan `apps/web/public/js/components/button.js` (`594` penggantian eksak).
- Migrasi database SQLite aman menggunakan `better-sqlite3` online `.backup()` dari `./storage/figmi.db` → `./storage/hf-fig.db` (`36864` bytes, `integrity_check: ok`, `matchSchema: true`, `matchCounts: true`, `matchMigrations: true`). `./storage/figmi.db` tetap dipertahankan utuh sebagai backup rollback.
- Pembaruan `apps/server/src/config/env.js`, `drizzle.config.js`, dan `.env.example` ke `HF_FIG_DB_PATH` & `./storage/hf-fig.db` (fallback transisi sementara `FIGMI_DB_PATH` dipertahankan).
- Menghapus `legacyAppName` dari `workspaceService.js` (`/api/health`) dan `previousName` dari `packages/shared/src/index.js`.
- **Pengecualian Terdokumentasi**: `metadata.json` (`"name": "Figmi"` — aturan platform AI Studio *never rename*), fallback sementara `FIGMI_DB_PATH`, backup `./storage/figmi.db`, catatan sejarah dokumen, dan guard uji `figmi-mark.svg` (`404`) di `tests/app-regression.test.js`. Status **Stage 04** tetap `Ready for Review` (Stage 05 belum dimulai).

---

## [0.5.0] — Stage 04: Canvas Engine (2026-12-27) — `Ready for Review`
### Added
- Paket Canvas 2D Engine terisolasi `@hf-fig/canvas-engine` (`packages/canvas-engine/package.json` & 17 modul `packages/canvas-engine/src/*.js`) tanpa akses langsung ke DOM/`window`/`ResizeObserver`.
- Sistem koordinat & matriks transformasi terkalibrasi DPR, kamera tunggal (`panBy`, cursor-anchored `zoomAt`/`setZoomAt`, `zoomToCenter`, `zoomIn`, `zoomOut`, `zoomToFit`, `reset`), scheduler frame coalescing (`requestRender()`, `renderNow()`, `start()`, `stop()`, `destroy()`), adaptive workspace grid, renderer bentuk (`FRAME`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE`, preview `TEXT`, fallback), `FRAME.clipContent`, serta geometric hit testing.
- Suite tes lengkap `tests/canvas-engine.test.js` (`6` suite uji) dan dokumentasi `docs/stages/STAGE-04-CANVAS-ENGINE.md` beserta `DEC-008`.
### Changed
- Mengganti stage DOM/CSS (`.artboard-frame`, `.canvas-stage`, `.canvas-grid-layer`, `.dynamic-page-stage`, `.engine-node`) pada `canvas-viewport.ejs`, `layout.css`, `editor.css`, `viewport.js`, `zoom.js`, `pan.js`, `contextMenu.js`, dan `state.js` menjadi `<canvas data-canvas-surface>` dengan `ResizeObserver` DPR-aware, ruler dinamis, proyeksi `.selection-overlay`, serta status `STAGE-04` di server & UI.

---

## [0.4.0] — Stage 03: Document Engine + HF Fig Rebranding (2026-12-27) — `Approved`
### Added
- Paket engine dokumen modular di `packages/document-engine/src/`: `constants.js`, `validation.js`, `serialization.js`, `engine.js`, `initialDocument.js`, dan `index.js` (`@hf-fig/document-engine`) dengan operasi CRUD Document/Page/Node, validator hierarki/kepemilikan, serialisasi JSON `schemaVersion = 1`, dan adapter SQLite `pages.nodes_json`.
- `README.md` di root, mount statis `/assets` untuk menyajikan logo emblem `"F"` gradien glossy `public/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` (di topbar, favicon, dan `og:image`), serta test runner `"test": "node --test tests/*.test.js"` dengan `tests/document-engine.test.js` dan `tests/app-regression.test.js`.
### Changed
- Rebranding produk **Figmi** -> **HF Fig** pada tampilan UI (`topbar.ejs`, `head.ejs`, `not-found.ejs`, `canvas-viewport.ejs`, `toolbar.js`), API/server (`workspaceService.js` `app: 'hf-fig'`, `errorHandler.js`, `index.js`, `migrate.js`), `package.json`, `apps/*/package.json`, `packages/*/src/index.js` (`@hf-fig/*`), dan seluruh dokumentasi (`DEC-007`), sembari mempertahankan `./storage/figmi.db`, `FIGMI_DB_PATH`, `--figmi-*`/`.figmi-*`, dan `metadata.json` `"name": "Figmi"` (aturan platform).
- Mengintegrasikan `createDocumentEngine()` di `webRoutes.js` dan browser (`state.js`, `sidebar.js`, `viewport.js`, `zoom.js`, `inspector.js`, `contextMenu.js`) termasuk rendering artboard per halaman (`HF Plays`, `Noktura`, `TikTok`) dan konversi opacity `0..1` <-> `0..100%`.
### Removed
- `apps/web/public/icons/figmi-mark.svg`, SVG transisi `hf-fig-mark.svg`, serta konstanta statis `SAMPLE_PAGES`, `SAMPLE_NODES`, dan `SAMPLE_LAYERS`.

---

## [0.3.0-docs] — Documentation System Standardization (2026-12-27)
### Added
- Folder dokumentasi kumulatif `docs/FULL/` (`README.md`, `FULL-PROJECT.md`, `FULL-ARCHITECTURE.md`, `FULL-DATABASE.md`, `FULL-DESIGN-SYSTEM.md`, `FULL-FEATURES.md`, `FULL-CHANGELOG.md`, `FULL-TESTING.md`, `FULL-ROADMAP.md`).
- Dokumen per-stage terstruktur untuk `STAGE-03-DOCUMENT-ENGINE.md` dengan status eksplisit `Planned`.
### Changed
- Menstandarkan `STAGE-00-PROJECT-FOUNDATION.md` (menggantikan `STAGE-00-FOUNDATION.md`), `STAGE-00-5-ARCHITECTURE-MIGRATION.md`, `STAGE-01-EDITOR-UI.md`, dan `STAGE-02-DESIGN-SYSTEM.md` ke format wajib 12 bagian dengan status eksplisit (`Approved` untuk Stage 00, 00.5, 01; `Ready for Review` untuk Stage 02).
- Menyelaraskan seluruh dokumentasi root di `docs/` agar konsisten dengan implementasi aktual dan catatan `docs/FULL/`.

---

## [0.3.0] — Stage 02: Design System (2026-12-27) — `Ready for Review`
### Added
- Token desain diperluas di `apps/web/public/css/tokens.css` (surface neutral, aksen/status, hierarki teks, focus ring, tipografi, spasi 4px, dimensi kontrol/ikon, radius, shadow, z-index `1`–`120`, motion).
- Arsitektur CSS modular 17 file: `reset.css`, `typography.css`, `layout.css` (dengan breakpoint desktop `<=1120px`, `<=900px`, `<=740px`), 11 component stylesheets (`apps/web/public/css/components/*.css`), refactored `editor.css`, dan `utilities.css`.
- 9 komponen EJS reusable baru di `apps/web/views/components/`: `button.ejs`, `icon-button.ejs`, `input.ejs`, `dropdown.ejs`, `tab.ejs`, `panel-section.ejs`, `checkbox.ejs`, `color-control.ejs`, `modal.ejs`.
- 10 sub-partial inspector di `apps/web/views/partials/inspector/` (`position`, `dimensions`, `constraints`, `appearance`, `fill`, `page-background`, `stroke`, `effects`, `export`, `prototype`).
- Simbol SVG `#ico-close` di `svg-sprite.ejs`.
- 7 modul JS reusable di `apps/web/public/js/components/`: `button.js`, `dropdown.js`, `tabs.js`, `checkbox.js`, `colorPicker.js`, `panelSection.js`, `modal.js`.
- Kontrol preset swatch warna + validasi input hex `#RRGGBB` di `colorPicker.js`, toggle checkbox `Clip` yang mengatur `overflow` frame di kanvas, serta dialog modal aksesibel untuk `Share (Demo)`.
### Changed
- Merefaktor `head.ejs`, `index.ejs`, `topbar.ejs`, `tool-rail.ejs`, `left-sidebar.ejs`, `bottom-toolbar.ejs`, `right-inspector.ejs`, `context-menu.ejs`, `app.js`, `toolbar.js`, `sidebar.js`, `inspector.js`, `tooltip.js`, `contextMenu.js`, `viewport.js`, dan `webRoutes.js` untuk memakai komponen design system.
### Fixed
- Memperbaiki bug pengikatan tunggal `toggle-sidebar` di `sidebar.js` menjadi `querySelectorAll` agar tombol rail dan tombol sidebar keduanya berfungsi.
- Menghapus seluruh atribut inline `style=` dan `on*=` dari template EJS.
- Menambahkan guard singleton `dataset.initialized` serta navigasi keyboard ARIA penuh di dropdown, context menu, tabs, modal, dan tooltip.

---

## [0.2.0] — Stage 01: Figmi Editor UI (2026-12-27) — `Approved`
### Added
- Antarmuka lengkap Figma UI3 dark mode di atas Express + EJS + CSS3 + Vanilla JS ES Modules (`topbar`, `tool-rail`, `left-sidebar`, `canvas-viewport`, `bottom-toolbar`, `right-inspector`, `context-menu`, `tooltip`).
- Logo `figmi-mark.svg`, sprite SVG lokal `svg-sprite.ejs`, dan `editor.css`.
- 12 modul JS (`core/{app,eventBus,state,keyboard}.js`, `components/{toolbar,sidebar,inspector,contextMenu,tooltip}.js`, `editor/{viewport,zoom,pan}.js`) dengan pan/zoom kanvas, 14 sample nodes, 3 sample pages, filter assets, context menu, dan shortcut keyboard.
### Removed
- File transisi Stage 00.5 `apps/web/public/css/shell.css` dan `apps/web/public/js/core/shell.js`.

---

## [0.1.5] — Stage 00.5: Architecture Migration (2026-12-27) — `Approved`
### Changed
- Migrasi penuh dari Fastify + React + Vite + Tailwind + TypeScript ke **Express 4 + EJS 7 + Pure CSS3 + Vanilla JS ES Modules** (`server.js`, `drizzle.config.js`, `scripts/check-syntax.js`, `apps/server/src/*.js`, `apps/web/routes/webRoutes.js`, `database/schema/index.js`, `packages/*/src/index.js`).
- Mempertahankan `./storage/figmi.db` dan `database/migrations/0000_initial_foundation.sql` secara utuh.
### Removed
- Seluruh dependensi & konfigurasi React, Vite, Fastify, Tailwind CSS, TypeScript, tsx, esbuild, dan lucide-react.

---

## [0.1.0] — Stage 00: Project Foundation (2026-12-27) — `Approved`
### Added
- Struktur repositori modular (`apps/`, `packages/`, `database/`, `storage/`, `docs/`).
- Skema SQLite (`documents`, `pages`, `assets`) dengan Drizzle ORM dan migrasi `0000_initial_foundation.sql`.
- Endpoint `/api/health` dan `/api/documents`, utilitas storage path confinement, serta dokumentasi awal `docs/`.
