# STAGE 03 — DOCUMENT ENGINE + HF FIG REBRANDING

- **Status Stage**: `Approved`
- **Tanggal Pembaruan**: `2026-12-27`
- **Identitas Produk**: **HF Fig** *(sebelumnya **Figmi**)*
- **Catatan Persetujuan Pengguna**: Stage 03 telah disetujui oleh pengguna dan dilanjutkan ke **Stage 04 — Canvas Engine**.

---

## 1. Stage Overview & Objectives

Stage 03 menyelesaikan dua mandat utama:
1. **Normalized Document Engine (`packages/document-engine/`)**: Membangun engine dokumen modular berbasis ES Modules murni (tanpa dependensi Express, EJS, DOM, Canvas, atau API khusus Node) sebagai sumber kebenaran (*single source of truth*) dokumen, halaman, dan hierarki node editor—menggantikan `SAMPLE_PAGES`, `SAMPLE_NODES`, dan `SAMPLE_LAYERS` statis dari Stage 01/02.
2. **Rebranding Produk `Figmi` -> `HF Fig`**: Mengganti seluruh identitas produk yang terlihat pengguna (*user-facing branding*), judul, menu, log server/migrasi, metadata paket, dokumentasi, dan logo brand aplikasi (`public/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`, termasuk favicon & `og:image`) menjadi **HF Fig**, sambil menjaga pengenal internal warisan yang sensitif terhadap kompatibilitas.

---

## 2. Scope & Acceptance Criteria

- [x] Engine dokumen modular tervalidasi dengan isolasi instance (`createDocumentEngine()`, nol global mutable state) di `packages/document-engine/`.
- [x] Operasi CRUD penuh Document, Page, dan Node beserta validasi hierarki (anti self-parenting, anti circular hierarchy, validasi kepemilikan page/doc, tipe parent container, tipe node terdaftar, opacity `0..1`, angka geometri finite).
- [x] Serialisasi/deserialisasi JSON deterministik (`schemaVersion = 1`), validator payload, skema migrasi maju, dan adapter `pages.nodes_json` SQLite (kompatibel v1 maupun migrasi node datar Stage 01).
- [x] Integrasi penuh di server (`apps/web/routes/webRoutes.js`) dan seluruh modul UI klien (`state.js`, `sidebar.js`, `viewport.js`, `zoom.js`, `inspector.js`, `contextMenu.js`, `topbar.ejs`, `left-sidebar.ejs`, `canvas-viewport.ejs`).
- [x] Penghapusan ketergantungan runtime pada `SAMPLE_PAGES`, `SAMPLE_NODES`, dan `SAMPLE_LAYERS`.
- [x] Rebranding penuh `Figmi` -> `HF Fig` di branding tampilan, menu, HTML `<title>`/`<meta>`/`<link rel="icon">`, halaman 404, endpoint kesehatan, logo emblem PNG `Glossy_Gradient_Ribbon_Emblem_5668a563.png` (disajikan via `/assets`), paket workspace, dan `README.md`.
- [x] Preservasi penuh `./storage/figmi.db`, `FIGMI_DB_PATH`, `database/migrations/`, serta token/kelas CSS (`--figmi-*`, `.figmi-*`).
- [x] Suite tes otomatis `node:test` lulus 100% tanpa regresi pada Stage 01/02.
- [~] **Catatan Jujur Platform AI Studio pada `metadata.json`**: Sesuai batasan platform (*"metadata.json: Set name/description on first turn (never rename)"*), field `"name": "Figmi"` pada `metadata.json` dipertahankan agar identitas applet AI Studio tidak rusak.

---

## 3. Audit Pra-Implementasi & Inventarisasi Branding

### A. Sumber Data Sampel yang Dihapus
1. `apps/web/routes/webRoutes.js`: array `SAMPLE_LAYERS` -> digantikan generator server `createInitialDocument(engine)` + `engine.flattenNodeTree(activePageId)` + serialized `<script id="hf-fig-initial-document" type="application/json">`.
2. `apps/web/public/js/core/state.js`: konstanta `SAMPLE_PAGES` dan `SAMPLE_NODES` -> digantikan `createDocumentEngine()` + `engine.deserializeDocument(...)` dari payload server (fallback `createInitialDocument(engine)`).
3. `apps/web/public/js/components/sidebar.js`, `viewport.js`, `inspector.js`, `contextMenu.js`: beralih ke `state.engine`, `getActivePage(state)`, `getPages(state)`, `getSelectedNode(state)`.

### B. Audit Branding (`Figmi` -> `HF Fig` vs Retensi Sengaja)
| Kategori | Target / File | Keputusan | Alasan |
| :--- | :--- | :--- | :--- |
| Logo Brand & Favicon | `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` (`public/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`; *hapus `figmi-mark.svg` & `hf-fig-mark.svg`*) | **Diubah ke HF Fig** | Emblem `"F"` gradien glossy pilihan pengguna untuk topbar (`20×20`), favicon, dan `og:image` |
| UI Header & Copy | `topbar.ejs`, `head.ejs`, `not-found.ejs`, `canvas-viewport.ejs`, `toolbar.js` | **Diubah ke HF Fig** | Menampilkan label `HF Fig`, menu `About HF Fig`, status `Stage 03 · HF Fig` |
| Server & Error Pages | `webRoutes.js`, `errorHandler.js`, `index.js`, `migrate.js`, `workspaceService.js` | **Diubah ke HF Fig** | Judul HTML `HF Fig — Design Editor`, log server/DB, `/api/health` (`app: 'hf-fig'`) |
| Workspace & Packages | `package.json`, `apps/*/package.json`, `packages/*/src/index.js`, `README.md` | **Diubah ke HF Fig** | `@hf-fig/*`, `"name": "hf-fig"`, dokumentasi root `README.md` |
| Database & Env | `./storage/figmi.db`, `FIGMI_DB_PATH` (`env.js`, `drizzle.config.js`), `database/migrations/` | **Dipertahankan** | Aturan preservasi DB & kompatibilitas data existing |
| CSS Tokens & Classes | `--figmi-*` (`tokens.css`), `.figmi-*` (`editor.css`, `buttons.css`, EJS) | **Dipertahankan** | Menghindari churn/regresi massal seluruh 17 stylesheet Stage 02 |
| Platform Applet Name | `metadata.json` (`"name": "Figmi"`) | **Dipertahankan** | Batasan lingkungan AI Studio (*never rename `metadata.json`*) |

---

## 4. Arsitektur & Model Document Engine (`packages/document-engine/`)

### Struktur Modul
- `src/constants.js`: `DOCUMENT_SCHEMA_VERSION = 1`, `NODE_TYPES` (`DOCUMENT`, `PAGE`, `FRAME`, `SECTION`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE`, `TEXT`), `registerNodeType()`, `getRegisteredNodeTypes()`, `isValidNodeType()`, `isContainerNodeType()`, `DocumentEngineError`, `generateId()` (Web Crypto + fallback), `cloneValue()`.
- `src/validation.js`: Validator skema dan integritas graf (`validateStoreDocument`) memeriksa keunikan ID, validitas tipe, kepemilikan `page.documentId` dan `node.documentId`/`node.pageId`, validitas `activePageId`, parent hanya `DOCUMENT`/`PAGE`/`FRAME`/`SECTION`/`GROUP`, deteksi self-parenting, orphan, multi-parent, dan siklus DFS.
- `src/serialization.js`: `serializeDocument()`, `deserializeDocument()`, `validateSerializedDocument()`, `migrateDocumentSchema()`, serta `exportPageNodesJson()` / `importPageNodesJson()` untuk integrasi kolom `pages.nodes_json` SQLite (termasuk migrasi node datar Stage 01).
- `src/engine.js`: `createDocumentEngine()` beserta fungsi murni ber-store:
  - Document: `createDocument`, `getDocument`, `updateDocument`, `renameDocument`, `deleteDocument`, `validateDocument`, `cloneDocument`.
  - Page: `createPage`, `getPage`, `updatePage`, `renamePage`, `deletePage`, `duplicatePage`, `reorderPages`, `setActivePage`.
  - Node & Tree: `createNode`, `getNode`, `updateNode`, `deleteNode`, `duplicateNode`, `moveNode`, `reparentNode`, `getChildren`, `getNodeTree`, `flattenNodeTree`, `findNode`.
- `src/initialDocument.js`: `createEmptyDocument()` dan `createInitialDocument()` (dokumen `Content` folder `HF Project` dengan 3 halaman: `HF Plays`, `Noktura` [aktif, 14 node Hero Landing], dan `TikTok`).
- `src/index.js`: Titik ekspor tunggal (`DOCUMENT_ENGINE_INFO.packageName = '@hf-fig/document-engine'`, `stage: 'STAGE-03'`, `status: 'active'`).

### Sinkronisasi Skala Opacity
Document Engine menyimpan `opacity` dalam skala ternormalisasi `0..1` (`0.85`, `0.9`, `1`), sedangkan Inspector UI menampilkan dan mengedit dalam persentase `0..100` (`inspector.js` melakukan konversi dua arah secara otomatis).

---

## 5. Daftar File yang Dibuat, Diubah, dan Dihapus

### File Dibuat
- `packages/document-engine/src/{constants,validation,serialization,engine,initialDocument}.js`
- `README.md`
- `tests/document-engine.test.js`
- `tests/app-regression.test.js`

### File Diubah
- `packages/document-engine/src/index.js`
- `packages/shared/src/index.js`, `packages/{editor-core,canvas-engine,graphics-engine,ui}/src/index.js`
- `package.json`, `apps/web/package.json`, `apps/server/package.json`
- `apps/server/src/{app,index,database/migrate,middleware/errorHandler,services/workspaceService}.js` (`app.js` memount `/assets` -> `public/assets/`)
- `apps/web/routes/webRoutes.js`
- `apps/web/views/layouts/head.ejs`, `apps/web/views/pages/{index,not-found}.ejs`
- `apps/web/views/partials/{topbar,left-sidebar,canvas-viewport,right-inspector}.ejs`
- `apps/web/public/css/{editor,components/buttons}.css`
- `apps/web/public/js/core/state.js`, `apps/web/public/js/components/{toolbar,sidebar,inspector,contextMenu}.js`, `apps/web/public/js/editor/{viewport,zoom}.js`
- Dokumentasi: `docs/stages/STAGE-03-DOCUMENT-ENGINE.md`, `docs/*.md`, `docs/FULL/*.md`

### File Dihapus
- `apps/web/public/icons/figmi-mark.svg` *(dan file transisi `hf-fig-mark.svg` digantikan emblem PNG pengguna)*

---

## 6. Hasil Pengujian & Bukti Aktual

- **Test Suite Terotomasi (`npm test` -> `node --test tests/*.test.js`)**: **PASS (`6/6` tests passed, `0` failed)**:
  - `Document Engine` (5 suite uji): isolasi instance, kloning defensif, Document CRUD & clone, Page CRUD & duplicate/reorder/ownership, Node CRUD & reparent/move/duplicate subtree, penolakan `DUPLICATE_ID` / `INVALID_NODE_TYPE` / `INVALID_PARENT_TYPE` / `INVALID_PARENT_OWNERSHIP` / `SELF_PARENTING` / `CIRCULAR_HIERARCHY` / `OUT_OF_RANGE`, serialisasi round-trip, penolakan JSON rusak & versi masa depan, adapter SQLite `pages.nodes_json` & migrasi node datar Stage 01, serta `registerNodeType`.
  - `HTTP Regression` (`tests/app-regression.test.js`): `GET /` `200`, judul `HF Fig — Design Editor`, `data-stage="STAGE-03"`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` `200` (`image/png`) + `<link rel="icon">`, `figmi-mark.svg` & `hf-fig-mark.svg` `404`, `/packages/document-engine/src/index.js` `200`, payload `#hf-fig-initial-document` valid saat deserialisasi ke `createDocumentEngine()`, `0` inline `style=`, `0` inline `on*=`, `/api/health` (`app: "hf-fig"`, SQLite terhubung), `/api/documents` `200`, `/404` memuat `HF Fig`.
- **Syntax & Lint (`npm run build` & `npm run lint`)**: **PASS (`Syntax verified for 46 JavaScript modules.`)**.
- **Database Migration (`npm run db:migrate`)**: **PASS** (`HF Fig SQLite migrations complete: {"connected":true,"sqliteVersion":"3.54.1","appliedMigrations":1,"tableCount":3,"documentCount":0}`).
- **Live Server Port 3000 (`curl`)**: **PASS** (`200` pada `/`, `/api/health`, `/api/documents`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`, semua modul `/packages/document-engine/src/*.js`, JS & CSS utama; `404` pada rute tidak dikenal).
- **Verifikasi Tidak Dijalankan (Keterbatasan Environment)**: Otomasi browser headless (`playwright` / `chromium`) tidak tersedia di kontainer; pengujian interaksi klik browser nyata direkomendasikan dilakukan secara manual di preview.

---

## 7. Known Issues & Langkah Berikutnya

- Node kanvas pada halaman `Noktura` masih memakai tata letak visual EJS untuk fidelitas piksel UI3 sementara halaman lain (`HF Plays`, `TikTok`) dirender dinamis via DOM Document Engine; seluruh rendering grafis kanvas interaktif (world coordinates, culling, hit testing) akan dibangun di **Stage 04 — Canvas Engine**.
- Persistensi mutasi dokumen penuh ke SQLite dijadwalkan di **Stage 11 — Database & Persistence** (saat ini mesin dokumen berjalan in-memory dengan adapter `exportPageNodesJson`/`importPageNodesJson` siap pakai).

---

### Navigasi Terkait
- [FULL Project Overview](../FULL/FULL-PROJECT.md)
- [Master Project Context](../FULL/MASTER-PROJECT-CONTEXT.md)
- [Stage Sebelumnya: STAGE 02 — Design System](./STAGE-02-DESIGN-SYSTEM.md)
