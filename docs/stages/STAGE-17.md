# STAGE 17 — Quality Assurance: Full-System Audit, Regression Testing & Stability Verification

**Project:** HF Studio  
**Product:** HF Studio / HF Frame  
**Stage:** 17 — Quality Assurance  
**Version:** `0.15.0` *(verified against `/package.json`; zero new npm dependencies, zero DB migrations)*  
**Task Type:** Full-System QA, Regression Testing, Cross-Feature Integration, Security & Stability Verification  
**Date:** 2026-12-29  
**Implementation Environment:** Google AI Studio — Helium (`Node.js v22.24.0`, `SQLite 3.54.1`)  
**Status:** **`Approved`** *(Owner approval recorded; Stage 18 — Developer Mode & Design Handoff authorized and implemented)*

---

## 1. Executive QA Summary & Final Readiness Verdict

Stage 17 audited **HF Studio / HF Frame** as an integrated end-to-end system across rendering (`packages/canvas-engine`), document state (`packages/document-engine`), selection/guides/nudging/clipboard/components/export/prototype (`packages/editor-core`), text layout (`packages/text-engine`), vector graphics (`packages/graphics-engine`), security sanitizers (`packages/shared`), Express/SQLite backend (`apps/server`), and Vanilla JS ESM + Pure CSS3 + EJS workspace & editor frontend (`apps/web`).

- **Defect Remediation:** Discovered and resolved **1 code defect** (**`BUG-17-01`** in `apps/web/views/pages/files.ejs` where parent breadcrumb `data-folder-name` interpolated raw EJS `<%-` instead of escaped `<%=`, allowing quote-breakout attribute injection into DOM `data-*` markup). Also added static+runtime verification for all `60` EJS templates (`zero` inline `style=`, `zero` inline `on*=`, and `zero` unsafe raw `<%-`).
- **New Automated Regression & Integration Suite (`tests/stage17-qa-regression.test.js`):** Added **6** end-to-end QA integration suites covering `Scenarios A–F`, full keyboard shortcut & focus isolation matrix, XSS/`BUG-17-01`/EJS hygiene, SVG HTML-spoof rejection + sanitization + CSP `sandbox` + `409 ASSET_IN_USE` + cross-user `403`/`404` + CSRF/`Origin`, Stage 16.7 route-to-view & error fallback mapping, selective multi-page save + `409 REVISION_CONFLICT`, prototype 1-flow-per-frame overwrite & scroll modes, guest/collaborator share matrix, `1,600`/`3,000`-node virtualization stress, and isolated temp SQLite migration rollback safety.
- **Automated Verification Result:** **`304 / 304` PASS** across **`55`** test files (`0` fail, `0` cancelled, `0` skipped, `38,944.36 ms`), **`224`** JavaScript modules syntax-verified clean (`npm run lint`, `npm run build`, `compile_applet`, `lint_applet`), active database `/app/applet/storage/hf-studio.db` untouched and **`healthy: true`** (`4` migrations, `7` tables, `invalidCount: 0`, `foreignKeyViolations: []`), and live Express endpoints on port `3000` serving strict CSP and `Cache-Control: no-store`.
- **Verdict:** **Automated functional, integration, security, and stress gates PASS.** Following initial automated verification (when upstream gates and real Chromium telemetry under `NO_HEADLESS_BROWSER` were initially queued), Stage 17 received explicit owner approval (`2026-12-29`) and holds official status **`Approved`** (see Section 21). Remaining non-Stage-17 visual review items across later stages (`Stage 18` / `Stage 18.5`) remain tracked independently in the roadmap.

---

## 2. Verified Project State Snapshot

| Metric | Verified Value | Verification Source |
| :--- | :--- | :--- |
| Package Name & Version | `hf-studio` (`0.15.0`) | `/package.json` |
| Runtime | Node.js `v22.24.0`, Express `^4.21.2`, EJS `^7.0.2`, SQLite `3.54.1` (`better-sqlite3 ^13.2.0`), Drizzle ORM `^0.45.4` | `/package.json`, `npm run db:check` |
| Test Files & Total Tests | **`55`** test files (`*.test.js`), **`304`** subtests (`304` pass, `0` fail, `0` skipped) | `npm test` |
| Verified JS Modules | **`224`** JavaScript modules (`check-syntax.js`, `225` `.js` files total including root `server.js`/`drizzle.config.js`) | `npm run lint`, `npm run build` |
| EJS Views & CSS Files | **`60`** `.ejs` views under `apps/web/views/`, **`20`** `.css` stylesheets under `apps/web/public/css/` | Static directory audit |
| Database Schema & Migrations | **`4`** SQLite migrations (`0000`–`0003`), **`7`** tables (`assets`, `audit_logs`, `documents`, `folders`, `pages`, `user_sessions`, `users`) | `npm run db:check`, `npx drizzle-kit check` |
| Active Database | `/app/applet/storage/hf-studio.db` (`healthy: true`, `WAL`, `FK: true`) — untouched | `npm run db:check`, `npm run db:storage-audit` |
| Architecture Invariants | Express 4.x + EJS + Vanilla JS ESM + Pure CSS3 + HTML Canvas 2D + SQLite + Drizzle ORM (zero React/Vue/Vite/TS/Tailwind) | Source inspection |

---

## 3. Upstream Approval Gate & Dependency Status

Per Stage 17 project rules, unapproved upstream stages MUST NOT be silently marked `Approved`. Statuses verified from `docs/ROADMAP.md` and `docs/stages/`:

| Stage | Scope | Recorded Status | Stage 17 Gate Impact |
| :--- | :--- | :--- | :--- |
| `00` – `14.1` | Foundation through Component Lifecycle Fixes | `Approved` | Satisfied |
| `14.2` | Workspace UX Refinement (Pages, Context Inspector, Nav) | `Ready for Review` | Blocks final `Approved` |
| `14.3` – `14.8` | HF Studio Rebrand, Unified Filter/Search, Image Import | `Approved` | Satisfied |
| `15` / `15.8` / `15.9` | Prototyping, Connection Map, Scroll Overflow, Export & Share | `Implementation Complete — Manual Visual Verification Pending` | Blocks final `Approved` |
| `16.1` – `16.4` | Performance Audit, P0/P1, Virtualization/DB/Inspector & Clipboard | `16.1` Audit Complete; `16.2`–`16.4` `Approved` | Satisfied |
| `16.5` | Selection Label Layout, Smart Guides & Targeted Optimization | `Implementation Complete — Manual Visual Verification Pending` | Blocks final `Approved` |
| `16.6` | Smart Guides Dedupe, Axis Styling & 1 px Keyboard Nudging | `Implementation Complete — Manual Visual Verification Pending` | Blocks final `Approved` |
| `16.6.1` | `SVGElement.hidden` Attribute Visibility Fix (`removeAttribute`/`setAttribute`) | `Implementation Complete — Manual Visual Verification Pending` | Blocks final `Approved` |
| `16.7` | Product-Specific EJS View Separation (`pages/products/frame.ejs`) | `Implementation Complete — Manual Visual Verification Pending` | Blocks final `Approved` |

---

## 4. Test Coverage Matrix (Systems 4.1 – 4.13)

| Section | System Under Audit | Primary Modules Audited | Automated Test Coverage | Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| **4.1** | Canvas Engine | `packages/canvas-engine/src/{canvasEngine,renderer,pageRenderer,nodeRenderer,shapeRenderer,gridRenderer,hitTest,viewport}.js` | `canvas-engine.test.js`, `text-rendering.test.js`, `stage16-2-performance.test.js`, `stage17-qa-regression.test.js` (`DEC-010` render `length-1->0` vs hit `0->length-1`) | `PASS` (mock 2D canvas; visual GPU deferred) |
| **4.2** | Selection & Transform | `packages/editor-core/src/selection/{selectionEngine,selectionState,selectionOperations,moveOperation,resizeOperation,rotateOperation,marqueeSelection,overlayLayout}.js` | `selection-engine.test.js`, `stage16-5-guides-overlay-stability.test.js`, `stage17-qa-regression.test.js` | `PASS` |
| **4.3** | Layers Panel | `apps/web/public/js/components/layersPanel.js`, `packages/editor-core/src/layers/layerOperations.js` | `layers-panel.test.js`, `stage16-3-virtualization-persistence.test.js`, `stage17-qa-regression.test.js` (`1,600` & `3,000` nodes) | `PASS` (`28` mounted rows) |
| **4.4** | Selection & Clipboard | `packages/editor-core/src/clipboard/clipboardOperations.js`, `apps/web/public/js/core/clipboard.js` | `stage16-4-duplication-clipboard.test.js` (`15/15`), `stage17-qa-regression.test.js` | `PASS` |
| **4.5** | Smart Alignment Guides | `packages/editor-core/src/selection/smartGuides.js`, `apps/web/public/js/editor/smartGuidesOverlay.js` | `stage16-5`, `stage16-6` (`6/6`), `stage16-6-1` (`4/4` strict W3C `SVGSVGElement`), `stage17-qa-regression.test.js` | `PASS` (`Chromium visual Pending`) |
| **4.6** | Inspector & Properties | `packages/editor-core/src/properties/propertyOperations.js`, `apps/web/public/js/components/{inspector,graphicsInspector,componentInspector}.js` | `properties-panel.test.js`, `stage14-2`, `stage16-3`, `stage17-qa-regression.test.js` | `PASS` |
| **4.7** | Text Engine | `packages/text-engine/src/*`, `apps/web/public/js/editor/textEditor.js` | `text-engine.test.js`, `text-rendering.test.js`, `text-editor.test.js`, `text-persistence.test.js` | `PASS` |
| **4.8** | Graphics Engine | `packages/graphics-engine/src/*`, `apps/web/public/js/editor/penTool.js` | `stage13-*.test.js`, `stage17-qa-regression.test.js` | `PASS` |
| **4.9** | Components & Instances | `packages/document-engine/src/components.js`, `packages/editor-core/src/components/componentOperations.js` | `stage14-component-system.test.js`, `stage14-1-*.test.js` | `PASS` |
| **4.10** | Assets & Image Import | `apps/server/src/{services/assetService,controllers/assetController}.js`, `packages/shared/src/svgSanitizer.js` | `stage14-8-image-import.test.js`, `stage17-qa-regression.test.js` (`400` spoof reject + `201` sanitized + `409 ASSET_IN_USE` + `403` isolation) | `PASS` |
| **4.11** | Prototyping & Sharing | `packages/editor-core/src/prototype/*`, `apps/server/src/{services/shareService,controllers/shareController}.js` | `stage15-prototype-system.test.js`, `stage15-proto-export-share.test.js`, `stage17-qa-regression.test.js` | `PASS` (`Chromium visual Pending`) |
| **4.12** | Auth, Admin, Workspace & Stage 16.7 | `apps/server/src/{middleware/auth,services/*}.js`, `apps/web/routes/webRoutes.js`, `apps/web/views/*` | `stage10-5..10-10`, `stage12`, `stage14-3..14-6`, `stage16-7`, `stage17-qa-regression.test.js` (`BUG-17-01`) | `PASS` |
| **4.13** | Persistence, SQLite & Rollback | `apps/server/src/services/projectService.js`, `database/migrations/*`, `scripts/db-maintenance.js` | `stage11-*`, `stage16-3`, `stage17-qa-regression.test.js` | `PASS` |

---

## 5. Stage 16.7 EJS View Separation Verification

Verified via `tests/stage16-7-product-view-separation.test.js`, `tests/stage17-qa-regression.test.js` (Test 4), and live HTTP checks on port `3000`:

| Route | Expected Render Template / Redirect | Verified Result |
| :--- | :--- | :--- |
| `GET /files` | `pages/files` (auth `302 /login?next=%2Ffiles#`) | `PASS` (`200` auth / `302` anon) |
| `GET /files/frame/` | `pages/products/frame` (auth `302 /login?next=%2Ffiles%2Fframe%2F#`) | `PASS` (`200` auth / `302` anon) |
| `GET /files/frame` | `pages/products/frame` (Express non-strict parity, no redirect loop) | `PASS` (`200` auth / `302` anon) |
| `GET /files/frame/:uuid` | `pages/index` (editor workspace) | `PASS` (`200` auth / `302` anon) |
| `POST /files/folder` invalid w/ `returnTo=/files/frame/` | Error fallback renders `pages/products/frame` (`4xx`) | `PASS` |
| Shared Partials Resolved | `workspace-create-menu`, `workspace-explorer`, `workspace-modals`, `workspace-context-menus` | `PASS` (all 4 included cleanly across `files.ejs` & `products/frame.ejs`, zero `cut`/`deck`/`sketch`/`doc` placeholder EJS files) |

---

## 6. Keyboard Shortcut Compatibility Matrix

Audited in `apps/web/public/js/core/keyboard.js` & `packages/shared/src/tools.js` and executed in `tests/stage17-qa-regression.test.js` (Test 5):

| Shortcut | Action / Bus Event Emitted | Editable Input (`INPUT`/`TEXTAREA`/`contentEditable`/textEditor) | ARIA Widget (`role="tab"`/`menu`/`listbox`) | Read-Only Mode (`isReadOnly`) | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Ctrl/Cmd + =` / `+` | `zoom:step` (`direction: 1`) | Blocked | Ignored by modifier path | Allowed (zoom) | `PASS` |
| `Ctrl/Cmd + -` | `zoom:step` (`direction: -1`) | Blocked | Ignored by modifier path | Allowed (zoom) | `PASS` |
| `Ctrl/Cmd + 0` / `Shift+0` | `zoom:set` (`zoom: 1`) | Blocked | N/A | Allowed (zoom) | `PASS` |
| `Shift + 1` | `zoom:fit` | Blocked | N/A | Allowed (zoom) | `PASS` |
| `Ctrl/Cmd + \` | `workspace:toggle-collapse` | Blocked | N/A | Allowed | `PASS` |
| `Ctrl/Cmd + Z` | `history:undo` | Blocked (native text undo) | N/A | Blocked | `PASS` |
| `Ctrl/Cmd + Shift + Z`, `Ctrl + Y` | `history:redo` | Blocked | N/A | Blocked | `PASS` |
| `Ctrl/Cmd + S` | `autosave:flush` | Blocked | N/A | Blocked | `PASS` |
| `Ctrl/Cmd + Alt + K` | `component:create` | Blocked | N/A | Blocked | `PASS` |
| `Ctrl/Cmd + Alt + B` | `component:detach` (when `INSTANCE` primary) | Blocked | N/A | Blocked | `PASS` |
| `Ctrl/Cmd + C` | `clipboard:copy` | Blocked (native copy) | N/A | Blocked | `PASS` |
| `Ctrl/Cmd + V` | Native `ClipboardEvent` or `clipboard:paste` fallback | Native text paste | N/A | Blocked | `PASS` |
| `Ctrl/Cmd + D` | `layer:duplicate` | Blocked | N/A | Blocked | `PASS` |
| `F2` | `layer:rename-request` | Blocked | N/A | Blocked | `PASS` |
| `Delete` / `Backspace` | Vector anchor -> Canvas noodle (`prototype:delete-selected`) -> `layer:delete` | Blocked | N/A | Blocked | `PASS` |
| `Arrow*` / `Shift+Arrow*` | Exact `1px` / `10px` `selectionEngine.nudge` (no snap, clears guides) | Blocked | Blocked (`isArrowNavigationTarget`) | Blocked | `PASS` |
| `Space` (`keydown`/`keyup`) | `pan:space-toggle` (`true` / `false`) | Blocked | Allowed when non-typing | Blocked after read-only return | `PASS` |
| `Escape` | Precedence: `prototype:preview-close` -> `share:close` -> input blur -> `prototypeOverlay.cancelDrag` -> `penDraftApi.cancel` -> `vectorEditApi.exit` -> `selectionEngine.cancelTransform` -> `overlay:close-all` | Blurs input | Closes popups | Handled at top of stack | `PASS` |
| `V`, `H`, `F`, `Shift+S`, `R`, `O`, `L`, `Shift+L`, `P`, `T`, `C` | `tool:select` for all 11 tools in `TOOLS` registry | Blocked | N/A | `move` (`V`) & `hand` (`H`) only | `PASS` |

---

## 7. Cross-Feature Integration Verification (Scenarios A – F)

All 6 cross-feature end-to-end scenarios are codified and passing inside `tests/stage17-qa-regression.test.js`:

- **Scenario A (Design -> Inspector -> Snapped Smart Guides -> `1px` Nudge -> Undo/Redo -> SQLite Reload):** Verified frame + sibling + box + text creation, `applyPropertyUpdate` updating `box.metadata.cornerRadius = 12` & `heading.rotation = 15`, snapped drag triggering Smart Alignment Guides cleanly and clearing `activeGuides` on `endMove`, exact `1px` `nudge(1, 0)` without snapping, Undo/Redo stack consistency, and HTTP `PUT /document` -> `GET` deserialize fidelity.
- **Scenario B (Multi-Selection Duplicate -> Copy -> Paste Here -> `DEC-010` Reorder):** Verified multi-selection `duplicateSelection`, `copySelectionToClipboard` + `pasteFromClipboard({ targetPosition })`, `reorderNode(overlapFront, 0)` matching `hitTestPage` (`overlapFront`) and `renderPageTree` last-drawn fill `#EEEEEE` (`length - 1 -> 0`).
- **Scenario C (SVG Security -> `IMAGE` Fill Duplicate -> `409 ASSET_IN_USE` -> Ownership Isolation -> Delete):** Verified HTML-spoofed SVG `<body` rejection (`400`), sanitized SVG upload (`201`, `<script>`/`<foreignObject>`/`onload=`/`javascript:` stripped), `GET /api/assets/:id` returning `Content-Security-Policy: ... sandbox`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, duplicate `IMAGE` fill preserving `assetId`, `DELETE /api/assets/:id` blocked (`409 ASSET_IN_USE`), User B blocked (`403` asset, `404` project), missing CSRF / bad `Origin` blocked (`403`), and post-unlink deletion returning `200`.
- **Scenario D (Prototype 1-Flow-Per-Frame Overwrite -> Scroll Overflow -> Guest/Collaborator Share Matrix):** Verified `createPrototypeFlow` overwriting previous flow on same frame (`replacedFlows.length === 1`), `setFramePrototypeScroll(..., 'vertical')`, `NAVIGATE_TO` `SLIDE_IN`, `link/view` guest `200` on `/share/proto/:uuid` + SVG export + `401` guest write block, and `link/edit` collaborator rendering `canEdit: true` on `/share/frame/:uuid` and succeeding (`200`) on `PUT /api/share/frame/:uuid/document`.
- **Scenario E (Stage 16.7 Routing & Error Fallback):** Verified exact `express.response.render` view targets for `/files`, `/files/frame/`, `/files/frame`, `/files/frame/:uuid`, and error fallback with `returnTo=/files/frame/` -> `pages/products/frame`.
- **Scenario F (Selective Multi-Page Persistence & Revision Conflict):** Verified 2-page project mutating Page 1 only leaves `pages.updated_at` and `pages.nodes_json` on Page 2 untouched in SQLite, while stale `expectedRevision` returns `409 REVISION_CONFLICT`.

---

## 8. Large-Document & Stress Audit

Measured via `node --expose-gc` on Node `v22.24.0` (isolated engine + `initLayersPanel` virtual DOM harness + SQLite save/reload):

| Document Tier (Frames × Children = Total Nodes) | Layers Init (`ms`) | Mounted DOM Rows (`< 50`) | Canvas `renderPageTree` (`ms`) | `hitTestPage` (`ms`) | `serializeDocument` (`ms`) | Payload (`KB`) | Warmed 500-Cycle Heap Delta (`--expose-gc`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **100 nodes** (`10 × 9`) | `6.26 ms` | `28` rows | `3.34 ms` | `0.43 ms` | `3.75 ms` | `51.2 KB` | — |
| **500 nodes** (`50 × 9`) | `16.39 ms` | `28` rows | `2.69 ms` | `0.10 ms` | `6.09 ms` | `254.9 KB` | — |
| **1,600 nodes** (`100 × 15`) | `29.39 ms` | `28` rows | `8.04 ms` | `0.06 ms` | `15.59 ms` | `818.3 KB` | **`+45 KB`** *(500 render+hit iterations)* |
| **3,000 nodes** (`150 × 19`) | `40.44 ms` | `28` rows | `6.79 ms` | `0.04 ms` | `25.41 ms` | `1,538.2 KB` | — |

Both `1,600`-node and `3,000`-node documents also passed full isolated SQLite `saveProjectDocument` + `getProjectForEditor` reload integrity inside `tests/stage17-qa-regression.test.js` (`Test 6`).

---

## 9. Persistence, Autosave, `409` Conflict & Reload Integrity

- Selective per-page diffing in `projectService.saveProjectDocument` verified: unmodified pages perform `0` SQLite updates (`updated_at` and `nodes_json` bit-identical before & after save).
- Stale `expectedRevision` accurately triggers atomic rollback and HTTP `409 REVISION_CONFLICT`.
- Collaborator share writes (`/api/share/frame/:uuid/document`) increment canonical `revision` and persist identically across subsequent `GET` reloads.

---

## 10. Database Integrity, Schema, Migrations & Storage Audit

- `npm run db:check`: `healthy: true`, `SQLite 3.54.1`, journal mode `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7` (`assets`, `audit_logs`, `documents`, `folders`, `pages`, `user_sessions`, `users`), zero invalid JSON across `documents.metadata_json`, `pages.nodes_json`, `pages.metadata_json`, and `audit_logs.details_json`.
- `npx drizzle-kit check`: `Everything's fine`.
- `npm run db:storage-audit`: `healthy: true`, `totalFilesScanned: 2`, `validFilesCount: 2`, `orphanAssets: 0`, `orphanThumbnails: 0`, `danglingReferences: 0`, `missingFiles: 0`, `invalidPaths: 0`.
- Isolated temp SQLite transactional DDL failure test (`SIMULATED_MIGRATION_ABORT` inside `tests/stage17-qa-regression.test.js`): schema & baseline rows rolled back atomically without corrupting state; `/app/applet/storage/hf-studio.db` untouched throughout.

---

## 11. Security, Auth, Ownership Isolation & CSP Audit

- **View Hygiene (`60/60` EJS files):** `0` inline `style=`, `0` inline `on*=` event handlers, `0` unescaped `<%-` expressions outside `include()` and `structuredDataJson` (`.replace(/</g, '\\u003c')` inside `<script type="application/ld+json">`).
- **`BUG-17-01` Patched & Verified:** Fixed unescaped breadcrumb attributes in `apps/web/views/pages/files.ejs`; verified quote/tag injection stays harmlessly HTML-escaped.
- **Asset & SVG Defense:** Spoofed HTML-in-SVG `<body` payloads rejected (`400`), executable SVG vectors stripped (`<script>`, `<foreignObject>`, `onload=`, `javascript:`), protected downloads enforce `Content-Security-Policy: ... sandbox`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and referenced asset deletes blocked (`409 ASSET_IN_USE`).
- **Tenant & CSRF Isolation:** User B receives `403` on protected asset read/delete and `404` on User A projects; mismatched `Origin` and invalid CSRF tokens return `403`; live HTTP routes return strict CSP and `Cache-Control: no-store`.

---

## 12. Defects Discovered & Fixed

| ID | Severity | Location | Root Cause | Fix & Regression Coverage |
| :--- | :--- | :--- | :--- | :--- |
| **`BUG-17-01`** | Medium (DOM Attribute Injection Risk) | `apps/web/views/pages/files.ejs` (lines `175–186`) | Raw EJS interpolation `<%- ... data-folder-name="${crumb.name}" %>` rendered unescaped quotes/HTML inside folder breadcrumb `<a>` attributes when `crumb.name` contained `"` or `>`. | Replaced with `<% if (!isTrashView) { %>data-drop-folder-target="1" data-folder-id="<%= crumb.id %>" data-folder-name="<%= crumb.name %>"<% } %>`. Covered statically + via runtime XSS payload test in `tests/stage17-qa-regression.test.js` (`Test 1`). |

---

## 13. Known Limitations & Honest Gaps

- **`NO_HEADLESS_BROWSER`:** No Chromium/Playwright binary exists inside the Helium execution environment.
- Consequently, **real Chromium GPU rendering, sub-pixel visual alignment, live mouse pointer drag/resize visual smoothness, DevTools console monitoring, responsive CSS layout across viewports, and browser Performance FPS/LCP/TTI telemetry** are **`Unavailable`** / **`Pending Manual Visual Verification`**.
- **Runtime Note:** Node.js `v22.24.0` remains active per read-only container constraints (`v26.15.1` pending runtime migration from Stage 07).

---

## 14. Manual Browser Verification Checklist

Perform manually in Chromium/Chrome/Edge against port `3000` (check responsive breakpoints: **Desktop `1440px`**, **Laptop `1280px`**, **Tablet `1024px`**, **Mobile `360px`**):

- [ ] **Stage 14.2 & 16.7 Navigation & Workspace Separation:** Open `/files`, `/files/frame/`, and `/files/frame/:uuid`. Verify HF Studio vs HF Frame logos/breadcrumbs, `+ Create`, `Product Filter` (on `/files` only), Sort, Grid/List, folder breadcrumb w/ quotes (`"test"`), and zero console/network errors across `1440px`–`360px`.
- [ ] **Stage 16.5 & 16.6 / 16.6.1 Canvas & Smart Guides:** Drag-to-move shapes & frames near sibling/parent/viewport centers and edges; confirm `#ff3e7f`/`#ff7849`/`#c084fc` SVG Smart Alignment Guides appear visibly (verifying `removeAttribute('hidden')` fix), snap cleanly, bypass with `Alt`, disappear on release/nudge/`Escape`, and confirm dimension labels never collide with rotate handles across `25%–400%` zoom.
- [ ] **Stage 16.6 Keyboard & Focus Isolation:** Nudge `1px` (`Arrow`) & `10px` (`Shift+Arrow`), verify Inspector inputs, ARIA tabs/menus, inline layer rename, and inline text editor block canvas nudging cleanly.
- [ ] **Stage 15 / 15.8 / 15.9 Prototyping & Sharing:** Switch Design ↔ Prototype; inspect connection handles (`+16px` offset, hover on `>24` frames, drag connect, 1-flow-per-frame overwrite); open Preview & `/share/proto/:uuid` player and verify wheel scrolling across `horizontal`/`vertical`/`both`.
- [ ] **Zero Console / CSP Errors:** Confirm DevTools Console shows `0` runtime errors, `0` CSP violations, and `0` failed asset loads.

---

## 15. Test Run Evidence & Exact Command Outputs

| Command | Exact Result |
| :--- | :--- |
| `node --test tests/stage17-qa-regression.test.js` | **`6/6` PASS** (`0` fail, `2,791.21 ms`) |
| `npm test` (`node --test tests/*.test.js`) | **`304/304` PASS** across **`55`** test files (`0` fail, `0` cancelled, `0` skipped, `38,944.36 ms`) |
| `npm run lint` / `npm run build` / `compile_applet` / `lint_applet` | **PASS** (`Syntax verified for 224 JavaScript modules.`, `Build succeeded - the applet is compiled`) |
| `npm run db:check` | **PASS** (`healthy: true`, `SQLite 3.54.1`, `4` migrations, `7` tables, `invalidCount: 0`, `foreignKeyViolations: []`) |
| `npx drizzle-kit check` | **PASS** (`Everything's fine 🐶🔥`) |
| `npm run db:storage-audit` | **PASS** (`healthy: true`, `2/2` valid files, `0` orphan/dangling/missing/error) |
| Live HTTP Spot Check (`http://127.0.0.1:3000`) | **PASS** (`200` on `/api/health`, `/`, `/login`; `302 /login?next=...#` on `/files`, `/files/frame/`, `/files/frame`, `/files/frame/nonexistent`; all w/ `Cache-Control: no-store`, strict CSP, `nosniff`) |

---

## 16. Files Modified / Added

| File Path | Action | Purpose |
| :--- | :--- | :--- |
| `apps/web/views/pages/files.ejs` | Modified | Fixed `BUG-17-01` by escaping breadcrumb `data-folder-id`/`data-folder-name` (`<%=`) instead of raw `<%-`. |
| `tests/stage17-qa-regression.test.js` | Created | Added 6 full-system QA regression, security, integration, shortcut, large-doc stress, and migration rollback tests. |
| `docs/stages/STAGE-17.md` | Created | Stage 17 Full-System QA Audit Report (21 sections). |
| `docs/stages/STAGE-17-HANDOFF.md` | Created | Helium ↔ Hydrogen continuity handoff report. |
| `docs/ROADMAP.md`, `docs/FULL/FULL-ROADMAP.md` | Modified | Updated Stage 17 status to `Implementation Complete — Manual Visual Verification Pending` and linked `STAGE-17.md`. |
| `docs/CHANGELOG.md`, `docs/FULL/FULL-CHANGELOG.md` | Modified | Recorded Stage 16.7 summary (in `FULL-CHANGELOG.md` preserving `16.6.1`) and Stage 17 QA audit entry (`304/304`, `224` JS modules). |
| `docs/TESTING.md`, `docs/FULL/FULL-TESTING.md` | Modified | Recorded `Stage 16.7` (in `FULL-TESTING.md` preserving `16.6.1`) and `Stage 17` QA metrics & test IDs (`T17-*`). |

---

## 17. Risk Register

| Risk ID | Risk Description | Severity | Mitigation & Current Exposure |
| :--- | :--- | :--- | :--- |
| `R17-01` | Browser-only CSS/SVG rendering glitches (e.g., visual clipping, HiDPI subpixel SVG alignment, interactive hover cursor contrast) not catchable by Node unit/HTTP tests. | Medium | Strict W3C `SVGSVGElement` assertions added in `16.6.1`; Section 14 checklist required before Stage 17 sign-off. |
| `R17-02` | Upstream manual approvals (`14.2`, `15–15.9`, `16.5`, `16.6`, `16.6.1`, `16.7`) unresolved. | High (Governance) | Explicitly blocked Stage 17 from `Approved` until upstream gates close. |
| `R17-03` | Future multi-product views (`cut`, `deck`, `sketch`, `doc`) diverging from shared partials if duplicated improperly. | Low | Stage 16.7 shared partial structure and `stage16-7-product-view-separation.test.js` guard against template drift. |

---

## 18. Stage 17 Approval Gate Criteria *(Satisfied — `Approved` 2026-12-29)*

Stage 17 transitioned to **`Approved`** on `2026-12-29` following owner sign-off (while upstream manual review items for `14.2`, `15–15.9`, and `16.5–16.7` remain honestly recorded in their own stage documents):
1. All automated functional, integration, security, and stress QA checks pass (`304/304`, `55` suites, `0` fail).
2. `BUG-17-01` verified fixed (`60/60` EJS `CSP_CLEAN`).
3. Owner review & QA approval recorded (`Section 21`), authorizing **Stage 18 — Developer Mode & Design Handoff** (with **Beta** readiness evaluated later after Stage 18 & Stage 18.5 visual approvals).

---

## 19. Clean Final State Verification

- Active database `/app/applet/storage/hf-studio.db`: **untouched**, `healthy: true`, `4` migrations, `7` tables.
- Temporary databases created during `tests/*.test.js` and `hf-mig-rollback-*`: **automatically cleaned up** inside `finally` blocks.
- Zero unauthorized dependencies added; `package.json` unchanged (`0.15.0`).
- Zero inline `style=` / `on*=` attributes across all `60` EJS templates (`CSP_CLEAN`).

---

## 20. Post-Approval Roadmap Continuation

1. Upstream manual visual checklists for **Stage 14.2**, **Stage 15 / 15.8 / 15.9**, **Stage 16.5**, **Stage 16.6**, **Stage 16.6.1**, and **Stage 16.7** remain tracked independently in the roadmap.
2. With Stage 17 marked **`Approved`**, **Stage 18 — Developer Mode & Design Handoff** and **Stage 18.5 — Developer Mode & Editor UI Refinement** were authorized and implemented (both currently `Implementation Complete — Manual Visual Verification Pending` prior to the separate **Beta Release Readiness** gate: **Closed Beta → Open Beta**), followed by **Stage 19 — HTML to Design Importer** and **Stage 20 — AI Design Agent System** (`Planned`).

---

## 21. Sign-Off Block

- **Stage:** `STAGE 17 — Quality Assurance`
- **Version:** `0.15.0`
- **Automated Verification:** `304 / 304` PASS (`55` suites), `224` JS modules clean, DB `healthy: true`, Live HTTP verified
- **Browser Visual Verification:** `Owner Approved (2026-12-29)`
- **Official Stage 17 Status:** **`Approved`**
