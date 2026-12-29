# HF Studio — FULL Project Overview (Cumulative Record)

*(Umbrella platform **HF Studio** featuring **HF Frame**; sebelumnya **HF Fig** sebelum Stage 14.3 dan **Figmi** sebelum Stage 03)*

- **Posisi Proyek Saat Ini**: `package.json: 0.16.0` (`"name": "hf-studio"`, `"engines": { "node": ">=26.15.1" }`; **runtime Preview aktif `Node.js v22.24.0`**, kompatibilitas isolated **`v26.15.1` verified `330/330` PASS** pre-Stage 19) · [`STAGE 17 — Quality Assurance`](../stages/STAGE-17.md) (**`Approved`**) · [`STAGE 18`](../stages/STAGE-18.md) & [`STAGE 18.5`](../stages/STAGE-18.5.md) (**`Implementation Complete — Manual Visual Verification Pending`**) · [`STAGE 18.6`](../stages/STAGE-18.6.md) (**`Implementation Partially Complete — Runtime Migration Pending`**) · [`STAGE 19 — Web to Frame`](../stages/STAGE-19-WEB-TO-FRAME.md) (**`Implementation Complete — Manual Visual Verification Pending`**; **`7/7`** Stage 19 + Toolbar PASS, **`334/334`** total PASS across **`59`** suites, **`251` JS modules**, **`63/63` EJS views `CSP_CLEAN`**, **`0` AI imports**, `db:check` & `storage-audit` `healthy: true`, `BUG-19-01` fixed) · [`STAGE 20 — AI Design Agent System`](../stages/STAGE-19-AGENT-SYSTEM.md) (**`Deferred — Future Development`**)
- **Stage Terakhir yang Disetujui (`Approved`)**: `STAGE 00`–`14.1`, `STAGE 14.3`–`14.8`, `STAGE 16.2`–`16.4`, dan `STAGE 17` (`STAGE 14.2` berstatus `Ready for Review`)
- **Milestone Berikutnya**: Tutup verification debt & migrasi **`Node.js 26.15.1`** pada **`STAGE 21 — Production Hardening & Final Quality Assurance`** → **`STAGE 22 — HF Studio v1.0.0 Stable Release`** (**Beta Release dihapus dari roadmap**)
- **Pembaruan Terakhir**: `2026-12-29`

> *Catatan*: Sumber kebenaran mutakhir tersedia di [MASTER-PROJECT-CONTEXT.md](./MASTER-PROJECT-CONTEXT.md), [FULL-ROADMAP.md](./FULL-ROADMAP.md), [docs/PROJECT.md](../PROJECT.md), [docs/ROADMAP.md](../ROADMAP.md), [STAGE-17.md](../stages/STAGE-17.md), [STAGE-18.md](../stages/STAGE-18.md), [STAGE-18.5.md](../stages/STAGE-18.5.md), dan [STAGE-18.6.md](../stages/STAGE-18.6.md); bagian di bawah mempertahankan catatan awal Stage 00–11 sebagai arsip historis.

---

## 1. Identitas dan Tujuan Proyek
**HF Fig** (sebelumnya **Figmi**) adalah aplikasi editor desain berbasis web yang dirancang dan dibangun secara independen dengan inspirasi antarmuka serta alur kerja **Figma UI3**. Proyek ini bertujuan merekonstruksi pengalaman desain profesional—mulai dari workspace kanvas gelap, engine dokumen ternormalisasi, engine render HTML Canvas 2D, hierarki layer, inspeksi properti, komponen reusable, hingga vektor, teks, riwayat undo/redo, persistensi SQLite, dan prototyping—secara bertahap dan terukur.

---

## 2. Stack Teknologi Final
*(Menggantikan stack awal React/Vite/Fastify/Tailwind/TypeScript dari Stage 00 melalui migrasi Stage 00.5 atas mandat pengguna)*

| Lapisan | Teknologi Final | Catatan |
| :--- | :--- | :--- |
| **Runtime** | Node.js `v22.24.0` | Kompatibel dengan target LTS 22.23.4+ |
| **Backend HTTP** | Express.js `4.21.2` | ES Modules (`"type": "module"`), berjalan pada `0.0.0.0:3000` |
| **Template Engine** | EJS `7.0.2` | Seluruh HTML aplikasi dirender di server melalui layout/partial/komponen |
| **Frontend Markup & Styling** | HTML5 + CSS3 Murni | 17 stylesheet modular berbasis CSS Custom Properties; tanpa Tailwind/Bootstrap |
| **Frontend Scripting** | Vanilla JavaScript ES Modules | 22 modul klien (`workspaceLayout.js`, `layersPanel.js` DI, `bottomToolbar.js` DI) + paket shared `/packages/{document-engine,canvas-engine,editor-core,shared}/src/*.js`; tanpa React/Vue/Vite/Webpack/jQuery |
| **Document Engine** | ES Modules (`@hf-fig/document-engine`) | Store terisolasi, validator graf & kepemilikan, `renameNode`, `duplicateNode` offset turunan, serialisasi JSON `v1`, adapter SQLite `pages.nodes_json` |
| **Canvas Engine** | HTML Canvas 2D ES Modules (`@hf-fig/canvas-engine`) | Kamera terpadu, transformasi DPR, adaptive grid, shape/frame/group/text renderer, `clipContent`, scheduler coalescing, hit testing (`DEC-010` revised) |
| **Editor Core (Selection + Layers)** | Pure ES Modules (`@hf-fig/editor-core`) | Selection Engine (`DEC-011`) & helper murni Layers (`layerOperations.js`, `DEC-012`): effective lock/hidden inheritance, drop plan validation, reorder/reparent |
| **Grafis & Ikon** | SVG Sprite + PNG Emblem (`Glossy_Gradient_Ribbon_Emblem_5668a563.png`) + HTML Canvas 2D | Grafik vektor lanjut / Bézier editor direncanakan di Stage 13 |
| **Database & ORM** | SQLite (`better-sqlite3` `13.2.0`) + Drizzle ORM `0.45.4` | WAL mode, foreign keys aktif, migrasi versi di `database/migrations/` |
| **Penyimpanan Lokal** | Filesystem Lokal (`./storage/`) | `./storage/hf-fig.db` (backup rollback `./storage/figmi.db`) + direktori `documents/`, `assets/`, `thumbnails/` |

---

## 3. Seluruh Stage & Statusnya
| Stage | Nama | Status | Tanggal Update | Catatan |
| :--- | :--- | :--- | :--- | :--- |
| [STAGE 00](../stages/STAGE-00-PROJECT-FOUNDATION.md) | Project Foundation | `Approved` | 2026-12-27 | Fondasi struktur repo, SQLite + Drizzle, migrasi awal |
| [STAGE 00.5](../stages/STAGE-00-5-ARCHITECTURE-MIGRATION.md) | Architecture Migration | `Approved` | 2026-12-27 | Migrasi total ke Express + EJS + CSS3 + Vanilla JS ESM; DB tetap utuh |
| [STAGE 01](../stages/STAGE-01-EDITOR-UI.md) | Editor UI | `Approved` | 2026-12-27 | Antarmuka editor UI3 gelap lengkap dengan pan/zoom |
| [STAGE 02](../stages/STAGE-02-DESIGN-SYSTEM.md) | Design System | `Approved` | 2026-12-27 | Token terpusat, 17 CSS, 11 komponen EJS, controller JS ARIA |
| [STAGE 03](../stages/STAGE-03-DOCUMENT-ENGINE.md) | Document Engine + HF Fig Rebranding | `Approved` | 2026-12-27 | Document Engine modular + rebranding penuh ke HF Fig & emblem PNG glossy |
| [STAGE 04](../stages/STAGE-04-CANVAS-ENGINE.md) | Canvas Engine | `Approved` | 2026-12-27 | HTML Canvas 2D Engine terisolasi, kamera tunggal, transform DPR, adaptive grid, shape rendering, hit testing (`DEC-010`), Left Nav vertikal & Bottom Toolbar |
| [STAGE 05](../stages/STAGE-05-SELECTION-ENGINE.md) | Selection Engine | `Approved` | 2026-12-27 | Selection Engine murni (`packages/editor-core`), single/multi select, marquee, drag-to-move, 8-handle resize, rotate, keyboard nudge, overlay, bug fix rotasi Frame/context menu/drag (`28/28`) |
| [STAGE 06](../stages/STAGE-06-LAYERS-PANEL.md) | Layers Panel | `Approved` | 2026-12-27 | Hierarchical tree (`DEC-010` revised), expand/collapse lokal, sync seleksi, inline rename (`F2`/`dblclick`), visibility/lock + pewarisan ancestor, drag-and-drop reorder/reparent, duplicate subtree offset, delete, context menu, keyboard nav (`34/34`) |
| [STAGE 06.5](../stages/STAGE-06-5-WORKSPACE-PANEL-TOOLBAR.md) | Workspace Panel System & Bottom Toolbar Improvement | `Approved` | 2026-12-27 | Unified workspace collapse (`Ctrl/Cmd+\`), independent panel resizers (`hf-fig.workspace.panels`, `MIN_CANVAS_WIDTH = 320`), 6-group split-button bottom toolbar (`TOOLBAR_GROUPS`, 11 tool aktual), upward root dropdown + `#ico-check` (`38/38`) |
| [STAGE 07](../stages/STAGE-07-SHAPES-DRAWING-TOOLS.md) | Shapes & Drawing Tools | `Approved` | 2026-12-27 | Interactive Rectangle/Ellipse/Line/Arrow/Frame/Section drawing, Line/Arrow endpoints, continuous custom SVG cursors (`[0.8.2]`) |
| [STAGE 08](../stages/STAGE-08-PROPERTIES-PANEL.md) | Properties Panel | `Approved` | 2026-12-27 | Live X/Y/W/H/R, Pointer Lock continuous scrubbing + edge-wrapping virtual cursor, shared aspect-ratio lock, rigid container rotation, `Mixed` multi-select (`[0.9.3]`) |
| [STAGE 09](../stages/STAGE-09-TEXT-ENGINE.md) | Text Engine | `Ready for Review` | 2026-12-27 | Pure `@hf-fig/text-engine`, Text tool (`T`) click/drag creation, aligned DOM inline editor + Escape policy, Canvas 2D renderer, Inspector formatting (`Mixed` + scrub), Layers live name sync (`[0.10.0]`, `78/78` tests, `104` JS modules) |
| STAGE 10–17 | Undo/Redo s.d. Quality Assurance | `Approved` (`14.2` `Ready for Review`; `15/16.5–16.7` Pending Manual Review) | 2026-12-29 | Lihat rincian lengkap di [FULL-ROADMAP.md](./FULL-ROADMAP.md) |
| STAGE 18 & 18.5 | Developer Mode & Design Handoff + Editor UI Refinement | `Implementation Complete — Manual Visual Verification Pending` | 2026-12-29 | Terimplementasi lengkap; menunggu verifikasi visual manual |
| STAGE 18.6 | Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration | `Implementation Partially Complete — Runtime Migration Pending` | 2026-12-29 | `14/14` Stage 18.6 PASS; runtime Preview masih `v22.24.0`, target `26.15.1` |
| STAGE 19 | Web to Frame ([`STAGE-19-WEB-TO-FRAME.md`](../stages/STAGE-19-WEB-TO-FRAME.md)) | `Implementation Complete — Manual Visual Verification Pending` | 2026-12-29 | Rekonstruksi deterministik URL → native HF Frame (tanpa AI; `334/334` PASS) |
| STAGE 19.1–19.3 | Web to Frame Refinement, Universal Fonts & Demo Workspace ([`19.1`](../stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md), [`19.2`](../stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md), [`19.3`](../stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md)) | `Implementation Complete — Manual Visual Verification Pending` | 2026-12-29 | AVIF, WOFF2/WOFF/TTF/OTF fonts, rich-text live editor, exact typography fidelity, missing-font lock, & `/demo/frame` IndexedDB workspace (`5/5` Stage 19.3 PASS; `347/348` full suite; `262` JS modules; `65/65` EJS `CSP_CLEAN`; zero SQLite writes) |
| STAGE 20 | AI Design Agent System ([`STAGE-19-AGENT-SYSTEM.md`](../stages/STAGE-19-AGENT-SYSTEM.md)) | `Deferred — Future Development` | 2026-12-29 | Ditangguhkan untuk pengembangan masa depan |
| STAGE 21–22 | Production Hardening & Final QA (`21`) → Stable Release `HF Studio v1.0.0` (`22`) | `Planned` | 2026-12-29 | Beta Release dihapus dari roadmap resmi |

---

## 4. Fitur yang Sudah Tersedia (Aktual s.d. Stage 06)
1. **Server, REST API & Testing Suite**:
   - Server Express (`server.js` -> `apps/server/src/index.js`) pada port `3000` dengan identitas **HF Fig**.
   - `GET /` membangun dokumen awal via `@hf-fig/document-engine` dan merender EJS dengan `data-stage="STAGE-06"`, `<canvas data-canvas-surface>`, upgraded `.selection-overlay` (8 handles, rotate handle, marquee box), SSR tree `Layers` terstruktur (`data-node-type`, `aria-level`, `draggable`, `depth 0..12`), dan snapshot JSON `#hf-fig-initial-document`.
   - `GET /api/health` mengembalikan `app: "hf-fig"`, `stage: "STAGE-06"`, versi Node.js, status SQLite `3.54.1`, dan status storage.
   - `GET /api/documents` membaca daftar dokumen dari SQLite via Drizzle ORM.
    - Suite uji terotomasi `npm test` (`node --test tests/*.test.js`) dengan `38/38` subtest lulus (`82` modul JS bersih).
2. **Normalized Document Engine (`packages/document-engine/`)**:
   - Isolasi instance (`createDocumentEngine()`), kloning defensif, Document/Page/Node CRUD, `cloneDocument`, `duplicatePage`, `reorderPages`, `duplicateNode`, `moveNode`, `reparentNode`, `getChildren`, `getNodeTree`, `flattenNodeTree`, `findNode`, `registerNodeType`.
   - Validator hierarki (anti self-parenting, anti circular hierarchy, validasi kepemilikan page/doc, tipe parent container, opacity `0..1`, angka geometri finite).
   - Serialisasi JSON `schemaVersion = 1` dan adapter SQLite `exportPageNodesJson()` / `importPageNodesJson()`.
3. **HTML Canvas 2D Engine (`packages/canvas-engine/`)**:
   - Engine terisolasi dengan DI `ctx`, `canvas`, `documentEngine`, dan `schedulerAdapter` (zero global DOM/window access).
   - Kamera tunggal (`panBy`, cursor-anchored `zoomAt`/`setZoomAt`, bounds clamp, `zoomToFit`, `reset`), transform dua arah DPR-aware, `ResizeObserver` tanpa reset kamera, coalescing scheduler, adaptive grid, dynamic rulers, shape/frame/group/text-preview rendering, `FRAME.clipContent`, error-safe balanced `save()`/`restore()`, serta `hitTest` klik kiri & klik kanan.
4. **Editor Shell UI3 & Design System (`HF Fig`)**:
   - Top bar dengan logo emblem gradien `"F"` (`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`), label **HF Fig**, toggle collapse workspace semantik (`data-action="toggle-workspace"`, `Ctrl/Cmd+\`), menu `About HF Fig`, judul dokumen dinamis dari Document Engine, status `Stage 06 · HF Fig`, zoom menu, dan dialog `Share (Demo)`.
   - Vertical left navigation 3 tab (`File` [aktif default], `Agent` [placeholder Gemini], `HTML to Design` [placeholder URL capture]), plus handle resize independen kiri (`180–420px`) & kanan (`200–420px`) yang tersimpan di `localStorage` (`hf-fig.workspace.panels`).
   - Bottom toolbar terpusat dengan **6 grup split-button (`TOOLBAR_GROUPS`)** untuk seluruh **11 tool aktual** (`@hf-fig/shared/tools.js`), dropdown grup `#bottom-toolbar-group-menu` & overflow `More` yang terbuka ke **atas** di root dokumen (`position: fixed`, `#ico-check`).
   - Right inspector yang membaca/memodifikasi properti node dan page langsung di Document Engine serta memicu render ulang Canvas Engine secara langsung.

---

## 5. Fitur yang Masih Direncanakan (`Planned`)
- **Stage 07**: Shapes & Drawing Tools (pembuatan interaktif Frame, Rectangle, Ellipse, Line, Arrow, Polygon, Star).
- **Stage 08–10**: Properties Panel edit penuh (X/Y/W/H/rotation/stroke/alignment), Text Engine kaya, serta riwayat Undo/Redo transaksional (Stage 10 — Stage 05 mendukung rollback in-gesture via snapshot).
- **Stage 11–17**: Persistensi CRUD penuh dokumen/aset SQLite, manajemen file & thumbnail, grafis vektor/boolean/masking/gradien, sistem komponen/instance/override, prototyping interaktif, optimasi performa spasial, dan QA regresi penuh.

---

## 6. Struktur Aplikasi Aktual
```text
hf-fig/
├── README.md                      # Dokumentasi ringkas HF Fig
├── server.js                      # Entry point Node.js -> Express server (port 3000)
├── drizzle.config.js              # Konfigurasi Drizzle Kit untuk SQLite
├── metadata.json                  # Metadata platform AI Studio ("name": "Figmi" — rule platform never-rename)
├── package.json                   # "name": "hf-studio", "version": "0.15.0" (catatan historis Stage 00–11 di bawah)
├── scripts/
│   └── check-syntax.js            # Validator sintaks ESM (`node --check`) untuk semua 82 file .js
├── tests/
│   ├── document-engine.test.js    # Unit test CRUD, invariants, serialisasi, SQLite adapter
│   ├── canvas-engine.test.js      # Unit & integration test Canvas Engine (lifecycle, camera, transforms, render, hit-test)
│   ├── navigation-toolbar.test.js # Unit & SSR test shared tools, 6 grup split-button, overflow, Left Nav, workspace controls
│   ├── workspace-panels.test.js   # Unit & mock-DOM test collapse, resizer persistence/clamping, pointer/keyboard, upward dropdown
│   ├── selection-engine.test.js   # Unit & integration test Selection Engine + Bug Fix Stage 05
│   ├── layers-panel.test.js       # Unit & integration test Layers Panel Stage 06 (14 area wajib)
│   └── app-regression.test.js     # Regresi SSR, API (STAGE-06), static assets, SVG/PNG logo, Canvas, context menu
├── apps/
│   ├── server/                    # @hf-fig/server
│   └── web/                       # @hf-fig/web (EJS views, 17 CSS, 22 JS ESM)
├── public/assets/aistudio/        # Glossy_Gradient_Ribbon_Emblem_5668a563.png (logo HF Fig)
├── database/
│   ├── schema/index.js            # Tabel Drizzle: documents, pages, assets
│   └── migrations/                # 0000_initial_foundation.sql + meta/
├── packages/
│   ├── document-engine/src/       # constants, validation, serialization, engine (+renameNode/offset), initialDocument, index
│   ├── canvas-engine/src/         # 17 modul Canvas 2D Engine (@hf-fig/canvas-engine)
│   ├── editor-core/src/           # selection/* (Stage 05) + layers/layerOperations.js (Stage 06)
│   └── {shared,graphics-engine,ui}/src/index.js
├── storage/                       # hf-fig.db (aktif), figmi.db (backup rollback), documents/, assets/, thumbnails/
└── docs/                          # Dokumentasi root, stages/, dan FULL/
```

---

## 7. Status Database & Pengujian
- **Database**: `./storage/hf-fig.db` aktif & terverifikasi (`SQLite 3.54.1`, `1` migrasi, `3` tabel, `0` baris dokumen); `./storage/figmi.db` dipertahankan utuh sebagai backup rollback.
- **Pengujian Stage 09 (`STAGE-09` / `[0.10.0]`)**: `npm test` (`78/78` passed, `0` failed, `3105.35ms`, termasuk `tests/text-{engine,rendering,editor,persistence}.test.js`), `lint_applet` (`104` JS modules bersih), `compile_applet` (PASS), `npm run db:migrate` (PASS; zero schema changes), live HTTP port `3000` (`200 OK`, `stage=STAGE-09`). Headless browser (`playwright` / `chromium`) tidak tersedia (`NO_HEADLESS_BROWSER`).
