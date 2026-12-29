# MASTER PROJECT CONTEXT — HF Studio (featuring HF Frame; formerly HF Fig / Figmi)

> **Dokumen Konteks Tunggal & Mandiri (*Copy-Ready Single Source of Truth*)**  
> **Pembaruan Terakhir**: `2026-12-29`  
> **Status Proyek Saat Ini**: `package.json: 0.16.0` (`"name": "hf-studio"`, `"engines": { "node": ">=22.0.0" }`) · **`5/5`** Stage 19.3 PASS w/ Chromium capture, **`347/348` full suite PASS** on `Node.js v22.24.0` (sole failure: pre-existing Turn-1 `engines.node` check in `stage18-6:70`; isolated **`Node.js v26.15.1`** verified at `330/330` pre-Stage 19), **`262` JS modules** syntax clean, **`65/65` EJS views `CSP_CLEAN`**, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `4` migrations `0000`–`0003`, `7` tables, `49/49` storage files valid) · **Active Preview runtime: `Node.js v22.24.0` (target `26.15.1` hosting migration pending)**  
> **Stage Aktif / Pending Verification**: [`STAGE 19.3 — Typography Fidelity & Demo Workspace`](../stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md) (`Implementation Complete — Manual Visual Verification Pending`) · [`STAGE 19.2`](../stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md) · [`STAGE 19.1`](../stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md) · [`STAGE 19 — Web to Frame`](../stages/STAGE-19-WEB-TO-FRAME.md) (`Implementation Complete — Manual Visual Verification Pending`) · [`STAGE 18.6 — Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration`](../stages/STAGE-18.6.md) (`Implementation Partially Complete — Runtime Migration Pending`) · [`STAGE 18 — Developer Mode & Design Handoff`](../stages/STAGE-18.md) & [`STAGE 18.5 — Developer Mode & Editor UI Refinement`](../stages/STAGE-18.5.md) (`Implementation Complete — Manual Visual Verification Pending`) · [`STAGE 15`](../stages/STAGE-15.md) *(incl. `15.8` & `15.9`)* & [`STAGE 16.5`–`16.7`](../stages/STAGE-16.md) (`Implementation Complete — Manual Visual Verification Pending`) · [`STAGE 14.2`](../stages/STAGE-14.2.md) (`Ready for Review`)  
> **Stage Terakhir yang Disetujui (`Approved`)**: [`STAGE 17 — Quality Assurance`](../stages/STAGE-17.md) (`Approved`), plus `STAGE 00`–`14.1`, `14.3`–`14.8`, `16.2`–`16.4`  
> **Milestone Berikutnya**: Penutupan verification debt & migrasi **`Node.js 26.15.1`** pada **`STAGE 21 — Production Hardening & Final Quality Assurance`** → **`STAGE 22 — HF Studio v1.0.0 Stable Release`** (**Beta Release dihapus dari roadmap**; `STAGE 20 — AI Design Agent System` **`Deferred — Future Development`**)

Seluruh fakta di bawah ini diverifikasi langsung terhadap source code aktual (`package.json`, `apps/server/src/config/env.js`, `drizzle.config.js`, `apps/server/src/middleware/auth.js`, `apps/server/src/app.js`, `apps/server/src/routes/apiRoutes.js`, `apps/web/routes/webRoutes.js`, `apps/web/views/layouts/head.ejs`, `packages/shared/src/products.js`), output `db:check` read-only, dan hasil pengujian terakhir.

---

## A. Project Identity & Brand Hierarchy

- **Umbrella Platform (Official Name)**: **HF Studio** (`HF_STUDIO_BRAND` in `packages/shared/src/products.js`)
  - **Public Landing**: `/` (`landing.css`, `landing.js`)
  - **Unified Workspace Hub**: `/files` (`All Projects`)
  - **Logo Asset**: `/assets/hf-studio-logo.png` (`public/assets/hf-studio-logo.png`)
- **Design Editor (Available Application)**: **HF Frame** (`DEFAULT_PRODUCT_ID = 'frame'`)
  - **Dedicated Workspace**: `/files/frame/`
  - **Canonical Editor URL**: `/files/frame/:uuid` (with `302` legacy redirects from `/files/design/:uuid` and `/files/project/:slug`)
  - **Logo Asset**: `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`
- **Future Suite Applications (`Coming soon`, not implemented)**:
  - `HF Cut` (`/files/cut/`), `HF Deck` (`/files/deck/`), `HF Sketch` (`/files/sketch/`), `HF Doc` (`/files/doc/`)
- **Current Naming & Explicit Legacy Exceptions (Verified from Source)**:
  - **Migrated to HF Studio / HF Frame**: Root `package.json` (`"name": "hf-studio"`, `"description": "HF Studio — Creative workspace platform featuring HF Frame"`), `/api/health` (`app: 'hf-studio'`), cookies (`hf_studio_sid`, `hf_studio_csrf`, `hf_studio_ws_layout`), primary DB path (`./storage/hf-studio.db`), primary env vars (`HF_STUDIO_*`), public/workspace/admin branding, and editor JSON script IDs (`#hf-frame-initial-document`, `#hf-frame-project-meta`).
  - **Retained Technical Names (Documented Transparently)**:
    - Internal npm workspace package scopes remain `@hf-fig/*` (`apps/server/package.json`, `apps/web/package.json`, `packages/canvas-engine/package.json`, `packages/text-engine/package.json`, etc.).
    - Existing CSS custom property / class tokens retain `--hf-fig-*` / `.hf-fig-*` prefixes (and `localStorage` keys such as `hf-fig.workspace.panels`) for continuity across existing tests and stylesheets.
    - `metadata.json` remains `"name": "Figmi"` per AI Studio platform rule (*never rename `metadata.json`*).
    - Legacy env var fallbacks remain in `apps/server/src/config/env.js` and `drizzle.config.js`: `HF_FIG_DB_PATH`, `FIGMI_DB_PATH`, `HF_FIG_STORAGE_DIR`, `HF_FIG_SESSION_TTL_HOURS`, `HF_FIG_BOOTSTRAP_SECRET`, `HF_FIG_TRUST_PROXY`, `HF_FIG_COOKIE_SECURE`.
    - Historical backup filenames under `storage/backups/` preserve their original `hf-fig-*` creation timestamps (`hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db`, `hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db`, and `storage/backups/legacy-hf-fig-db/`).
- **Historical Migration Lineage**: `Figmi` (Stages 00–02) → `HF Fig` (Stages 03–14.2) → **`HF Studio` featuring `HF Frame`** (Stage 14.3 onward).

---

## B. Core Development Rules & Security Invariants

1. **Fixed Stack & Pure ES Modules**:
   - Pure JavaScript ES Modules (`"type": "module"`) across server, `packages/*`, and browser (`<script type="module">`).
   - Run directly via `node server.js` on single port `3000` (`0.0.0.0:3000`) with zero frontend bundlers or build steps.
   - Keep `packages/document-engine/` free of Express, EJS, DOM, Canvas, or Node-only APIs; keep `packages/canvas-engine/` and `packages/text-engine/` free of direct browser globals (inject adapters).
2. **Security Controls (Verified in `apps/server/src/middleware/auth.js` & `apps/server/src/app.js`)**:
   - **CSP Header (`securityHeadersMiddleware`)**:
     `default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`
   - Zero inline `onclick=`/`on*=` handlers or inline `style=` in EJS templates; escape dynamic EJS output (`<%= ... %>`) and escape `<` as `\u003c` in embedded JSON scripts.
   - Auth: async `crypto.scrypt` + `timingSafeEqual`, HTTP-only session cookie `hf_studio_sid` (SHA-256 token hash in `user_sessions`), pre-auth CSRF cookie `hf_studio_csrf`, layout preference cookie `hf_studio_ws_layout`, `csrfProtection` (`X-CSRF-Token` / `_csrf` + `Origin`/`Referer` host match), rate limiters on `/login`, `/setup`, `/share/frame/*`, and `*/export`.
   - HTTP Compression & Cache Policy (Stage 16.2): zero-dependency streaming Brotli/gzip (`apps/server/src/middleware/compression.js`: `br` q=4 / `gzip` level=6, `>= 1024` B, `Vary: Accept-Encoding`, weak `ETag` per RFC 9110, strips `Accept-Ranges` on compressed streams). Static assets (`/static`, `/assets`, `/packages`) return `public, max-age=300, must-revalidate` (or `public, max-age=31536000, immutable` **only** when `?v=...` query param is present). All `/api/*`, auth, editor, shared editor, and player HTML responses enforce **`Cache-Control: no-store`**.
   - Safe DOM APIs (`createElement`, `createElementNS`, `textContent`) for dynamic layer/ruler/overlay/search UI; `resolveSafeStoragePath()` path confinement; parameterized Drizzle/`better-sqlite3` queries; strict `user_id` ownership isolation and server-authoritative `metadata_json._share` rules.
3. **Database Preservation & Schema Discipline**:
   - Never delete, overwrite, or reset `/app/applet/storage/hf-studio.db`, `storage/backups/*`, or `database/migrations/`.
   - All future schema changes require incremental Drizzle migrations (`npm run db:generate` → `npm run db:migrate`).
   - Preserve `DEC-010` revised layer stacking order (`length - 1` → `0` render, `0` → `length - 1` hit-test).
4. **Stage Approval Policy**:
   - Never mark a stage `Approved` without explicit owner visual review and approval.

---

## C. Mandatory Technology Stack & Constraints

- **Runtime**: Node.js `v22.24.0` active in AI Studio Preview (`GOOGLE_RUNTIME=nodejs22`). Isolated SHA-256-verified **`Node.js v26.15.1`** (`npm 11.21.3`, `ABI 147`, `SQLite 3.54.1`) passes **`330/330` tests** and `db:check` with zero native rebuild (`better-sqlite3 13.2.0` Node-API). Active hosting migration remains pending (do not alter `engines.node`).
- **Backend**: Express.js `^4.21.2` (`apps/server/src/app.js`, `defaultJsonParser: 4mb`, `urlencoded: 2mb`, route-scoped `16mb` JSON parser on `POST */export`).
- **Templating**: EJS `^7.0.2`.
- **Styling**: Pure CSS3 with custom properties (`cssScope` in `apps/web/views/layouts/head.ejs`: `landing | editor | player | share | site`; modular CSS under `apps/web/public/css/` including `editor.css`, `developer-mode.css`, `share-player.css`, `site.css`, and `components/dropdowns.css`).
- **Frontend**: HTML5, Vanilla JS ES Modules, SVG Sprite, HTML Canvas 2D.
- **Database & ORM**: SQLite (`3.54.1`) via `better-sqlite3` (`^13.2.0`) + Drizzle ORM (`^0.45.4`) + Drizzle Kit (`^0.31.11`) + `dotenv` (`^17.2.3`). Zero new npm dependencies added in Stages 16.2–18.5.
- **Testing**: Built-in Node Test Runner (`npm test` → `node --test tests/*.test.js`), syntax lint (`npm run lint` → `node scripts/check-syntax.js`).
- **Strictly Prohibited**: React, Vue, Angular, Svelte, Next.js, Nuxt, Astro, Vite, Webpack, Rollup, Parcel, esbuild, Tailwind CSS, Bootstrap, jQuery, TypeScript/`tsx`.

---

## D. Actual Project Architecture & Active Routes

```text
hf-studio/
├── .env.example                   # PORT, HF_STUDIO_DB_PATH, HF_STUDIO_STORAGE_DIR, HF_STUDIO_*
├── drizzle.config.js              # SQLite ./storage/hf-studio.db (HF_STUDIO_DB_PATH -> HF_FIG_DB_PATH -> FIGMI_DB_PATH)
├── metadata.json                  # Platform metadata ("name": "Figmi" — never rename)
├── package.json                   # "name": "hf-studio", "version": "0.15.0"
├── server.js                      # Entry point -> startServer() on 0.0.0.0:3000
├── scripts/                       # bootstrap-admin.js, check-syntax.js (251 modules), db-maintenance.js, bench-stage16-*.js
├── tests/                         # 59 *.test.js files + helpers/testServer.js (334/334 PASS)
├── packages/
│   ├── document-engine/src/       # constants, validation, serialization, components, storeCache, engine, initialDocument, index
│   ├── canvas-engine/src/         # renderer, canvasEngine, pageRenderer, nodeRenderer, shapeRenderer, gridRenderer, hitTest, viewport, camera, thumbnailRenderer, ...
│   ├── text-engine/src/           # textMetrics (WeakMap cache), textLayout, textFormatting, validation, constants, ...
│   ├── graphics-engine/src/       # Bézier, planar booleans, gradients, image fills, DEC-010 masking
│   ├── editor-core/src/           # selection/ (incl. overlayLayout, smartGuides), drawing/, layers/, properties/, graphics/, vector/, components/, prototype/, export/, search/, history/, assets/, clipboard/, pages/, dev/ (Stage 18 inspector/measurements/tokens/codeGenerators/handoffPackage/zipBuilder)
│   ├── shared/src/                # products.js, tools.js (11 tools, 6 groups), svgSanitizer.js (14.8), index.js
│   └── ui/src/index.js
├── apps/
│   ├── server/src/                # @hf-fig/server
│   │   ├── app.js                 # securityHeaders, compressionMiddleware, static cache policy, auth, csrf, /api, /, error handlers
│   │   ├── config/env.js          # HF_STUDIO_* env vars + legacy fallbacks
│   │   ├── middleware/            # auth.js, compression.js, rateLimit.js, errorHandler.js
│   │   ├── controllers/           # auth, admin, project, asset, health, share, export, handoff (Stage 18), thumbnail
│   │   ├── services/              # auth, admin, audit, project, asset, workspace, share, thumbnail
│   │   ├── database/              # client.js, migrate.js, maintenance.js
│   │   ├── routes/apiRoutes.js
│   │   └── storage/paths.js
│   └── web/                       # @hf-fig/web
│       ├── routes/webRoutes.js    # SSR routes + ?m=dev/?m=design preservation + pages/products/frame.ejs (16.7)
│       ├── views/                 # layouts/head.ejs (62 CSP_CLEAN templates), pages/* (incl. products/frame, prototype-player, share-view), partials/* (incl. inspector/developer.ejs), components/* (incl. custom-dropdown.ejs 18.5)
│       └── public/
│           ├── css/               # landing.css, site.css, editor.css, developer-mode.css (18/18.5), share-player.css, tokens/reset/typography/layout/utilities, components/*
│           └── js/                # core/* (incl. modeController.js, clipboardCopy.js), components/* (incl. developerPanel.js, custom-dropdown in dropdown.js), pages/*, editor/* (incl. developerOverlay.js, smartGuidesOverlay.js, imageImporter.js)
├── database/                      # schema/index.js (7 tables) + migrations/ (0000–0003)
├── storage/                       # hf-studio.db, backups/, documents/, assets/, thumbnails/
├── public/assets/                 # hf-studio-logo.png + aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png
└── docs/                          # PROJECT, ROADMAP, ARCHITECTURE, DATABASE, DESIGN_SYSTEM, DECISIONS, CHANGELOG, TESTING, stages/, FULL/
```

### Active Web Routes (`apps/web/routes/webRoutes.js`)
- **Public & Auth**: `GET /`, `GET/POST /setup`, `GET/POST /login`, `GET /logout` (405), `POST /logout`
- **Sharing & Standalone Player (Stage 15)**:
  - `GET /share/frame/:documentId` (canonical share editor route; supports `?m=dev` / `?m=design`)
  - `GET /share/view/frame/:documentId` (read-only shared editor view)
  - `GET /share/edit/frame/:documentId` (authenticated shared edit route)
  - `GET /share/proto/:documentId` (standalone Prototype Player — `cssScope: 'player'`, drops `editor.css` & `site.css`)
- **Workspace & Editor**:
  - `GET /files` (All Projects hub), `GET /files/frame/` & `GET /files/frame` (`pages/products/frame.ejs`, Stage 16.7), `GET /files/{cut,deck,sketch,doc}/` (`Coming soon`)
  - `GET /files/recent`, `GET /files/trash`, `GET /files/trash/f/:folderId`, `GET /files/trash/folder/:folderParam`
  - `GET /files/f/:folderId`, `GET /files/folder/:folderParam`, `POST /files/new`, `POST /files/folder*`, `POST /files/project/:slug/*`, `POST /files/trash/empty`
  - `GET /files/frame/:uuid` (canonical editor w/ Frame ↔ Dev `?m=dev`/`?m=design`), `302` legacy redirects: `GET /files/design/:uuid`, `GET /files/project/:slug`
  - `GET /files/settings`, `POST /files/settings/password`
- **Admin (RBAC `admin`)**: `GET /admin`, `GET /admin/users`, `GET/POST /admin/users/create`, `GET/POST /admin/users/:id`, `POST /admin/users/:id/reset-password`, `POST /admin/users/:id/delete`

### Active API Routes (`apps/server/src/routes/apiRoutes.js`)
- `GET /api/health` (`app: 'hf-studio'`, `appVersion` from `/package.json`), `GET /api/documents`, `POST /api/workspace/layout`, `GET /api/admin/summary`
- Projects & Autosave: `GET/POST /api/projects`, `POST /api/projects/{move,duplicate,trash}`, `GET/PATCH/DELETE /api/projects/:slug`, `PUT /api/projects/:slug/document`, `GET/PUT /api/projects/:slug/share`, `POST /api/projects/:slug/export` (`16mb`), `POST /api/projects/:slug/handoff` (`Stage 18` JSON preview / CRC-32 ZIP), `GET/PUT /api/projects/:slug/thumbnail`, `POST /api/projects/:slug/{duplicate,trash,restore}`
- Shared Document APIs: `GET /api/share/frame/:documentId`, `PUT /api/share/frame/:documentId/document`, `GET /api/share/frame/:documentId/assets/:assetId`, `POST /api/share/frame/:documentId/export` (`16mb`), `POST /api/share/frame/:documentId/handoff` (`Stage 18`)
- Trash, Folders & Assets: `POST /api/trash/{restore,delete,empty}`, `GET/POST /api/folders`, `POST /api/folders/move`, `PATCH/DELETE /api/folders/:id`, `POST /api/folders/:id/{duplicate,trash,restore}`, `GET/POST /api/projects/:slug/assets`, `GET/DELETE /api/assets/:id`

---

## E. Database Configuration, Integrity & Historical Record Discrepancies

- **Active Database Path**: `/app/applet/storage/hf-studio.db`
- **Env Vars**: `HF_STUDIO_DB_PATH` (fallbacks: `HF_FIG_DB_PATH`, `FIGMI_DB_PATH`), `HF_STUDIO_STORAGE_DIR` (fallback: `HF_FIG_STORAGE_DIR`), `HF_STUDIO_BOOTSTRAP_SECRET`, `HF_STUDIO_SESSION_TTL_HOURS`, `HF_STUDIO_TRUST_PROXY`, `HF_STUDIO_COOKIE_SECURE`.
- **Verified Live Read-Only Check (`node scripts/db-maintenance.js check`, `2026-12-29`)**:
  - `healthy: true`, `SQLite 3.54.1`, `journalMode: wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`
  - `appliedMigrationCount: 4` (`0000_initial_foundation.sql`, `0001_overrated_husk.sql`, `0002_folder_trash_lifecycle.sql`, `0003_stage11_persistence_indexes.sql`), `tableCount: 7`
  - Row counts: `users: 1`, `user_sessions: 1`, `folders: 0`, `documents: 1`, `pages: 1`, `assets: 0`, `audit_logs: 5` (`nullOwnerDocuments: 0`, `invalidJson: 0`)
- **Recorded Database Discrepancies / Snapshots (Preserved Honestly)**:
  - **Prior-environment dataset (`2 users, 2 folders, 6 documents, 6 pages`)**: Existed in a pre-fork environment where `storage/` was excluded by `.gitignore`; **not present and not recovered** in this workspace.
  - **Stage 11.2 accepted baseline (`DEC-022`, `storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db`)**: `1 user / 0 sessions / 0 folders / 0 documents / 0 pages / 0 assets / 2 audit_logs`.
  - **Stage 14.3 post-migration snapshot (`storage/backups/hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db`, legacy DB archived in `storage/backups/legacy-hf-fig-db/`)**: `1 user / 0 sessions / 0 folders / 1 document / 1 page / 0 assets / 2 audit_logs`.
  - **Current active `hf-studio.db` (`2026-12-29`)**: `1 user / 1 session / 0 folders / 1 document / 1 page / 0 assets / 5 audit_logs` (reflects subsequent active session & audit activity; no migration drift).
  - **Known FK Drift (`DEC-021`)**: `0001_overrated_husk.sql` retains `ON DELETE NO ACTION` on `assets.user_id`, `documents.folder_id`, and `documents.user_id` while schema declares `SET NULL`/`SET NULL`/`RESTRICT`; preserved without destructive rebuilds and enforced atomically in service transactions.

---

## F. Complete Roadmap Status

| Stage | Name | Status |
| :--- | :--- | :--- |
| `00`–`08` | Project Foundation through Properties Panel | `Approved` |
| `09` | Text Engine (`[0.10.0]`) | `Approved` |
| `10` | Undo / Redo System (`[0.11.0]`) | `Approved` |
| `10.5`–`10.11` | Auth/Admin, Routing, Fragments, Dropdowns, Files UX, Admin UI, Multi-Select/DnD, Landing Page | `Approved` |
| `11` | Database & Persistence Extensions (`11.1` Audit & `11.2` `DEC-022`) | `Approved` |
| `12` | File Management (`12.1`–`12.4`) | `Approved` |
| `13` | Advanced Graphics (+ `13.1` Pen Tool Lifecycle Fix) | `Approved` |
| `14` | Component System | `Approved` |
| `14.1` | Component Lifecycle Bug Fix & Figma-Aligned Layers / Inspector UI | `Approved` |
| `14.2` | Workspace UX Refinement | `Ready for Review` |
| `14.3` | HF Studio Foundation & Full Rebranding | `Approved` |
| `14.4` | Unified Multi-Product Files Workspace | `Approved` |
| `14.5` | Workspace Simplification & Unified Create Menu | `Approved` |
| `14.6` | Unified Product Filter Dropdown | `Approved` |
| `14.7` | HF Frame Unified Sidebar Search | `Approved` |
| `14.8` | UI3 Compact Topbar & Left Rail Cleanup ([`STAGE-14.8.md`](../stages/STAGE-14.8.md)) | `Approved` |
| `15` | HF Frame Prototyping, Export & Sharing System (`15.8`, `15.9`) | `Implementation Complete — Manual Visual Verification Pending` |
| `16.1` | Performance Audit & Baseline Benchmark ([`STAGE-16.1.md`](../stages/STAGE-16.1.md)) | `Audit Complete` |
| `16.2`–`16.4` | Performance Optimization, UI Virtualization/Persistence, Canvas Text Drag Smoothness ([`STAGE-16.2.md`](../stages/STAGE-16.2.md), [`STAGE-16.3.md`](../stages/STAGE-16.3.md), [`STAGE-16.4.md`](../stages/STAGE-16.4.md)) | `Approved` |
| `16.5`–`16.7` | Consolidated Optimization/Smart Guides (`16.5`–`16.6.1`), Product Landing Pages (`16.7`) | `Implementation Complete — Manual Visual Verification Pending` |
| `17` | Quality Assurance ([`STAGE-17.md`](../stages/STAGE-17.md) · [`Handoff`](../stages/STAGE-17-HANDOFF.md)) | `Approved` |
| `18` | Developer Mode & Design Handoff ([`STAGE-18.md`](../stages/STAGE-18.md) · [`Handoff`](../stages/STAGE-18-HANDOFF.md)) | `Implementation Complete — Manual Visual Verification Pending` |
| `18.5` | Developer Mode & Editor UI Refinement ([`STAGE-18.5.md`](../stages/STAGE-18.5.md) · [`Handoff`](../stages/STAGE-18.5-HANDOFF.md)) | `Implementation Complete — Manual Visual Verification Pending` |
| `18.6` | Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration ([`STAGE-18.6.md`](../stages/STAGE-18.6.md) · [`Handoff`](../stages/STAGE-18.6-HANDOFF.md)) | `Implementation Partially Complete — Runtime Migration Pending` |
| `19` | Web to Frame ([`STAGE-19-WEB-TO-FRAME.md`](../stages/STAGE-19-WEB-TO-FRAME.md); supersedes [`STAGE-18-HTML-TO-DESIGN.md`](../stages/STAGE-18-HTML-TO-DESIGN.md)) | `In Progress` |
| `20` | AI Design Agent System ([`STAGE-19-AGENT-SYSTEM.md`](../stages/STAGE-19-AGENT-SYSTEM.md)) | `Deferred — Future Development` |
| `21` | Production Hardening & Final Quality Assurance | `Planned` |
| `22` | Stable Release (`HF Studio v1.0.0`) | `Planned` |

---

## G. Verified Stage 17, 18 & 18.5 Verification Summary

### Automated Verification (`2026-12-29`, `package.json: 0.15.0`)
- **Stage 18.5 Latest Automated Baseline (`0.15.0`)**:
  - **`npm test`**: **`315/315` PASS** across **`57` test suites** (`85,092.13 ms`, `0` fail, `0` skipped).
  - **`npm run lint` / `lint_applet` & `compile_applet`**: **PASS (`237` JavaScript modules verified; build succeeded)**.
  - **EJS CSP Audit**: **`62/62` templates `CSP_CLEAN`** (`0` inline `<script>` / `<style>` / `on*=` attributes).
  - **`npm run db:check` & `npx drizzle-kit check`**: **PASS** (`storage/hf-studio.db` untouched & `healthy: true`, `4` migrations, `7` tables, `0` FK violations, `0` invalid JSON; zero new npm dependencies; zero DB migrations).
- **Stage 18 Automated Baseline (`0.15.0`)**: **`311/311` PASS** across **`56` test suites**, **`236` JS modules**, **`61/61` EJS views `CSP_CLEAN`**, `0` new npm deps / `0` DB migrations.
- **Stage 17 Automated Baseline (`0.15.0`, `Approved`)**: **`304/304` PASS** across **`55` test suites**, **`224` JS modules**, DB `healthy: true`, `storage-audit` clean, `BUG-17-01` fixed and verified.
- **Browser Visual Verification**: **`Pending`** for **Stage 18** and **Stage 18.5** *(no headless Chromium/Playwright binary available in container)*.

### Stage 18 & 18.5 Implemented Scope Summary
- **Stage 18 (10 areas)**: Frame ↔ Dev (`?m=dev` / `?m=design`) mode switching with state preservation (`popstate`, query/`#hash`, zero dirtying), read-only inspection safeguards, Inspector properties + read-only `INSTANCE` resolution, SVG redline measurements & spacing, deterministic `CSS`/`HTML`/`EJS` codegen + Clipboard fallback, document-derived `--hf-*` design tokens, asset inspection, CRC-32 server ZIP handoff export (`POST /api/projects/:slug/handoff` & `/api/share/frame/:documentId/handoff`) with security/CSRF/ownership safeguards, automated tests (`7/7` suites), and documentation.
- **Stage 18.5 (12 deliverables)**: Reusable custom dropdown for Preview (`custom-dropdown.ejs` + `initCustomDropdowns`), custom dropdown for `Inspect`/`Code`/`Tokens`/`Assets`/`Export`, resizable Developer panel, synchronized Frame Mode ↔ Developer Mode panel width via shared `workspaceLayout.js` state, `Design` → `Frame` mode rename, removed topbar `Draft` badge, `Saved` indicator without `r(n)` suffix (retaining internal `409 REVISION_CONFLICT`), replaced `SQLite` status label with dynamic app version (`HF Frame v0.15.0` from `/package.json`), removed bottom canvas shortcut hint while preserving shortcuts, moved `Import` into `HF Frame` dropdown menu, removed standalone `Files` link next to `HF Frame` while keeping `Back to workspace files` navigation, and synchronized EJS/CSS/JS/state/event handlers.

---

## H. Instructions for the Next Session

1. **Wait for owner manual visual verification & approval** using [`docs/stages/STAGE-18.md`](../stages/STAGE-18.md) and [`docs/stages/STAGE-18.5.md`](../stages/STAGE-18.5.md) (plus corresponding handoff docs) before marking Stage 18 or Stage 18.5 `Approved`.
2. **Release Strategy (No Beta)**: Beta Release (Closed/Open Beta) has been **removed** from the roadmap. Target directly **Stage 21 (Production Hardening & Final Quality Assurance)** → **Stage 22 (HF Studio v1.0.0 — Stable Release)**. Stage 20 (AI Design Agent System) is **`Deferred — Future Development`**.
3. Preserve `Node.js v22.24.0`, zero unauthorized dependencies, strict CSP (`62/62` clean), `no-store` on private/auth/API/doc/share routes, `DEC-010` ordering, Stage 15.8/15.9, 16.2–16.5, 17, 18, and 18.5 invariants, and `/app/applet/storage/hf-studio.db` + `storage/backups/`.
