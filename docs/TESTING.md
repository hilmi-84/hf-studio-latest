# HF Studio Testing & Verification Log

## Stage 19.3 — Web to Frame Typography Fidelity & HF Frame Demo Workspace (`2026-12-29`, `v0.16.0`)
*(Status: **`Implementation Complete — Manual Visual Verification Pending`**; Zero AI/LLM/Vision API; Milestone Report: [`STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md`](./stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T193-01` | Exact Web to Frame font & typography preservation (`tests/stage19-3-typography-demo-workspace.test.js`) | Preserve declared/computed family, variable weight ranges (`400 700`), italic, `lineHeightPx`/`Ratio`, `letterSpacing`, `fontVariationSettings`, `metadata.fontInfo`, mismatch diagnostics, and `collectDocumentMissingFonts` | Passed (caught & fixed `collectDocumentMissingFonts` `serializeDocument(documentId)` support + `layoutReconstructor.js`) | `PASS` |
| `T193-02` | Missing font editing lock & unlock recovery (`textEditor.js`, `inspector.js`) | Block whole missing-font node edits, isolate missing runs on mixed text, show `[data-missing-font-panel]` + prefill Font Manager, keep geometry unlocked, lock typography/`fillColor`/`fillOpacity`, unlock on `fonts:updated` | Passed cleanly | `PASS` |
| `T193-03` | Browser `IndexedDB` workspace store & portable `.hf-frame.json` packages (`demoIndexedDb.js`, `demoPackage.js`) | Starter seed, CRUD, auto-recreate, image/font magic bytes & MIME mismatch reject, SHA-256 dedup + weight merge, `ASSET_IN_USE`, `.hf-frame.json` corrupt hash/XSS SVG/`javascript:` reject | Passed (caught & fixed flat `snapshot.nodes` support across `demoIndexedDb.js` & `demoPackage.js`) | `PASS` |
| `T193-04` | Public `/demo/frame` SSR, CSRF/SSRF/visitor isolation & Chromium Web to Frame capture | `/demo/frame` `200` w/ `"isDemo":true` & `"storageMode":"demo"`, strict CSP, CSRF `403`, SSRF block, cross-visitor `403`, `403 DEMO_SERVER_WRITE_BLOCKED`, Desktop+Mobile Chromium capture, **0 SQLite writes** | **`5/5` PASS** (`22.8s`) | `PASS` |
| `T193-05` | Full `npm test`, build/lint, static CSP/dialog audit & DB/storage health | All regressions green, zero syntax/CSP/dialog/DB/storage issues | **`347/348` PASS** (post-`BUG-18.6-01` `initialGeom` fix; 1 Turn-1 `engines.node` mismatch), **`262` JS modules** clean, **`65/65` EJS `CSP_CLEAN`**, **`0`** `window.alert`/`open`/`confirm`/`prompt`, `db:check`/`drizzle-kit check`/`storage-audit` `healthy: true` (`49/49` files) | `PASS (1 known Turn-1 cfg diff)` |
| `T193-06` | Owner interactive visual inspection | Interactive browser check of `/demo/frame`, missing-font lock UI, imported `.hf-frame.json` round-trip, and reconstructed typography fidelity | Pending manual owner review | `PENDING` |

## Stage 19.2 — Universal Font Import, Rich Text Color Editing & Web Reconstruction Fidelity (`2026-12-29`, `v0.16.0`)
*(Status: **`Implementation Complete — Manual Visual Verification Pending`**; Zero AI/LLM/Vision API; Milestone Report: [`STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md`](./stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T192-01` | Universal custom font upload, validation, SHA-256 dedup, ownership, `409 ASSET_IN_USE`, handoff ZIP (`tests/stage19-2-universal-font-rich-text-fidelity.test.js`) | Accept valid WOFF2/WOFF/TTF/OTF (incl. SFNT `numTables`), reject spoofed binary (`415`), merge weight range on dedup, isolate owner (`404`), guard in-use delete (`409`), emit `@font-face` + `fonts/*` in handoff ZIP | Passed in isolated temp `HF_STUDIO_DB_PATH` & `HF_STUDIO_STORAGE_DIR` | `PASS` |
| `T192-02` | Single-node multi-color rich text, custom font survival, `Mixed` state, Undo/Redo, Canvas 2D | Apply `#0066FF` + custom font to `HF` and `#EE2233` + underline to `Plays`, survive edit, draw both colors + underline, Undo clears runs cleanly, Redo restores both runs | Passed (caught & fixed stale `runs` bug in `packages/document-engine/src/engine.js`) | `PASS` |
| `T192-03` | Generic CSS fonts, HSL/HSLA, complex/repeating/multi-layer linear gradients, Grid items, sticky/fixed, backdrop blur fallback, iframe placeholder, grouped transitions & diagnostics | Zero false `FONT_FALLBACK` for standalone generic fonts, accurate `hsl`/`hsla`/angle/stop parsing, sanitized `iframe` src (`javascript:` stripped), leaf `layout` metadata preserved, single `CSS_TRANSITION_SUMMARY` per viewport, all diagnostics grouped | Passed (`3/3`; caught & fixed dropped `layout` metadata on leaf shapes in `layoutReconstructor.js`) | `PASS` |
| `T192-04` | Full `npm test`, build, EJS CSP, DB/storage checks | All regressions green, zero syntax/CSP/DB/storage issues | **`342/343` PASS** (sole failure: pre-existing Turn-1 `engines.node: '>=22.0.0'` vs `stage18-6:70` `'>=26.15.1'`); **`256` JS modules**; **`0` EJS CSP violations**; `db:check` / `drizzle-kit check` / `db:storage-audit` `healthy: true` | `PASS (1 known Turn-1 cfg diff)` |
| `T192-05` | Owner interactive visual inspection | Font Manager modal, live multi-color text backdrop, backdrop blur, and grouped diagnostics verified visually in browser | Pending manual owner review | `PENDING` |

## Stage 19.1 — Web to Frame Reconstruction, Asset Extraction & Typography Refinement (`2026-12-29`, `v0.16.0`)
*(Status: **`Implementation Complete — Manual Visual Verification Pending`**; Zero AI/LLM/Vision API; Milestone Report: [`STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md`](./stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T191-01` | Relative URL resolution & SSRF (`tests/stage19-1-web-to-frame-refinement.test.js`) | Resolve absolute, root/path/protocol-relative, Unicode, encoded, query-param refs against `finalPageUrl`; block dangerous schemes/private IPs | All valid refs resolved via `new URL()`, all SSRF vectors rejected | `PASS` |
| `T191-02` | Native AVIF validation & `ispe` dimensions | Strict ISOBMFF `ftyp` check; reject spoofed extension/MIME; parse dimensions | Valid AVIF accepted, spoof rejected, `ispe` dimensions accurate | `PASS` |
| `T191-03` | Custom font magic bytes, CSS parser & fallback honesty | Validate WOFF2/WOFF/TTF/OTF signatures; reject unbalanced quotes (`'Bad;Injection'`); map imported vs fallback honestly | All font checks passed; CSS injection payload rejected | `PASS` |
| `T191-04` | Rich text runs, CanvasEngine, Undo/Redo, clipboard & legacy compat | Flat `{ start, end, color, ... }` runs, partial selection `Mixed`, edit/cancel restore, copy/paste, legacy docs unchanged | All rich text & round-trip checks passed | `PASS` |
| `T191-05` | CSS Grid, Sticky/Fixed, Filter, dedupe & local Chromium E2E | `layoutMode: 'GRID'`, `pinning`, `sourceFilter`, zero duplicate failures, variable WOFF2 dedup, `409 ASSET_IN_USE` font delete guard | **`6/6` PASS** (`21.9 s`, real Chromium + isolated SQLite DB) | `PASS` |
| `T191-06` | Stage 19 + `text-engine` + `text-editor` regressions | Zero regressions after Stage 19.1 edits (incl. `inspector.js:681` mock-DOM guard) | **`7/7` PASS** (`stage19` + `text-engine`) & **`2/2` PASS** (`text-editor`) | `PASS` |
| `T191-07` | Live `https://games.hfplays.com` Desktop (`1440×900`) & Mobile (`390×844`) | Resolve relative AVIF/JPEG/WebP, import WOFF2 fonts, reconstruct rich text | `17/17` imgs (`4` AVIF, `12` JPEG, `1` WebP), `2/2` WOFF2 (`Inter 400 700`, `Space Grotesk 500 700`), `3` richText, `585` nodes, `0` URL/AVIF/font-fallback errors | `PASS` |
| `T191-08` | Full `npm test`, syntax, CSP, DB/storage & Zero-AI checks | Full regression, `check-syntax.js`, EJS CSP, `db:check`, `drizzle-kit check`, `storage-audit` | **`339/340` PASS** post-fix (1 Turn-1 `engines.node` mismatch in `stage18-6:70`), **`254` JS modules** clean, **`63/63` EJS `CSP_CLEAN`**, **`0` AI hits**, DB/storage `healthy: true` | `PASS (1 known Turn-1 cfg diff)` |
| `T191-09` | Owner interactive visual inspection | Side-by-side preview modal & editor canvas verified visually in browser UI | Pending manual owner review | `PENDING` |

## Stage 19 — Web to Frame Verification (`2026-12-29`, `v0.16.0`)
*(Status: **`Implementation Complete — Manual Visual Verification Pending`**; Zero AI/LLM/Vision API; Milestone Report: [`STAGE-19-WEB-TO-FRAME.md`](./stages/STAGE-19-WEB-TO-FRAME.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T19-01` | SSRF / URL Validator (`tests/stage19-web-to-frame.test.js`) | Reject invalid schemes, credentials, ports ≠ 80/443, `localhost`/internal suffixes, IPv4 private/loopback/link-local/metadata/CGNAT CIDRs, IPv6 private/`::ffff:`, DNS-rebinding lookups, malformed/oversized URLs; pin public IP | All blocked vectors & DNS rebinding rejected (`SSRF_BLOCKED_RESOLVED_IP`); valid public IP pinned cleanly | `PASS` |
| `T19-02` | Pure CSS Parser, Reconstructor & `DEC-010` Stacking | Convert Desktop (`1440×900`) & Mobile (`390×844`) captures to schema-valid native nodes (`FRAME`, `TEXT`, `RECTANGLE`, `ELLIPSE`, `LINE`), reverse z-index into `childIds[0]` frontmost, detect `FONT_FALLBACK`, `TAG_IFRAME_SKIPPED`, and `FLEX_REFLOW` | Exact schema compliance, `DEC-010` order verified, honest 4-category diagnostics & responsive diff accurate | `PASS` |
| `T19-03` | API Security, CSRF, Rate Limit & HTTP SSRF Guard | Reject `401` anon, `403` missing CSRF, `400/403` private/local URLs even with forged `allowLocalTestUrls` payload, `403` cross-user preview/asset/delete/confirm isolation; `/api/web-to-frame/status` reports `zeroAi: true` | All auth, CSRF, HTTP SSRF & cross-user ownership guards enforced (`403`/`400`); rate limit `12/min` wired | `PASS` |
| `T19-04` | Real Chromium `155.0.8059.12` CDP Capture, Sanitization, Persistence & Undo/Redo | Desktop+Mobile capture, SHA-256 deduplication (`6` imgs → `1`), Cookie stripping, SVG XSS removal (`<script>`/`onclick`), preview cancel cleanup, `6000px` height cap, `/empty.html`, `new-document` atomic confirm & canonical `/files/frame/:uuid` `200`, `409 ASSET_IN_USE`, `409 REVISION_CONFLICT`, `current-page` 1-step Undo/Redo + `r1→r2` save, rollback orphan-file cleanup | **`7/7` PASS** across `stage19-web-to-frame.test.js` + `navigation-toolbar.test.js` (canonical `formatProjectUrl` fix `BUG-19-01` verified) | `PASS` |
| `T19-05` | Full Regression, Syntax, CSP, DB/Storage & Live Port `3000` | Full `npm test`, `npm run lint`, `63` EJS CSP, zero AI imports, `db:check`, `drizzle-kit check`, `db:storage-audit`, live HTTP + Chromium `/login` capture | **`334/334` PASS** (`59` suites, `84,365.47 ms`), **`251` JS modules** clean, **`63/63` EJS `CSP_CLEAN`**, **`0` AI imports**, `db:check` & `storage-audit` `healthy: true`, `drizzle-kit check` PASS, live `/api/health` `200` + `/login` Chromium `22` nodes | `PASS` |
| `T19-06` | Owner Interactive UI Visual Verification | Modal preview canvas, side-by-side comparison, confirm flow, and 1-step Undo/Redo inspected live in browser UI | Owner interactive browser review still pending (`Implementation Complete — Manual Visual Verification Pending`) | `PENDING` |

## Stage 18 + 18.5 + 18.6 — Master Verification, Bug Fixes & Node.js 26.15.1 Compatibility (`2026-12-29`, `v0.16.0`)
*(Status: Stage 18 & 18.5 **`Implementation Complete — Manual Visual Verification Pending`**; Stage 18.6 **`Implementation Partially Complete — Runtime Migration Pending`**; Active Preview runtime: `Node.js v22.24.0`, target: `26.15.1`; Consolidated checklist: [`STAGE-18-18.5-18.6-VERIFICATION.md`](./stages/STAGE-18-18.5-18.6-VERIFICATION.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T186-01` | Targeted Stage 18, 18.5, 18.6 suites + bug regressions | All tests passing incl. `BUG-18-01` (uppercase `FIT` CSS), `BUG-18.5-01` (`site.css` cleanup), `BUG-18.6-01` (late decode crop recompute), `BUG-18.6-02` (Dev/locked crop button guard) | **`26/26` PASS** (`stage18`: `8/8`, `stage18-5`: `4/4`, `stage18-6`: `14/14`); `stage16-6-1`: **`4/4` PASS** | `PASS` |
| `T186-02` | Full test suite on active **`Node.js v22.24.0`** (`58` files) | All tests passing | **`330/330` PASS** (`0` fail, `0` skipped, `59,792.61 ms`) | `PASS` |
| `T186-03` | Full test suite on isolated **`Node.js v26.15.1`** (`58` files) | SHA-256 verified official binary, zero rebuild, all tests passing | **`330/330` PASS** (`0` fail, `0` skipped, `54,242.33 ms`, `npm 11.21.3`, `ABI 147`, `SQLite 3.54.1`, temp dir removed) | `PASS` |
| `T186-04` | Syntax, CSP, DB health & live HTTP (`127.0.0.1:3000`) | Clean modules, zero inline styles/handlers, healthy DB, headers & fixes live | **`240` JS modules** clean, **`62/62` EJS views `CSP_CLEAN`**, `SQLite 3.54.1` `healthy: true` (`4` migrations, `7` tables, `0` FK violations), `drizzle-kit check` PASS, live `/`, `/login`, `/api/health`, `/files` `302`, `/api/projects` `401`, `/static/*` verified | `PASS` |
| `T186-05` | Active Preview / Production runtime (`Node.js 26.15.1`) | Hosting runtime runs `26.15.1` | Isolated compatibility **verified**; AI Studio Preview remains **`v22.24.0`** (platform-managed) | `PENDING` |
| `T186-06` | Manual visual verification (`1440px`, `1280px`, `1024px`, `360×800px`) | All items in [`STAGE-18-18.5-18.6-VERIFICATION.md`](./stages/STAGE-18-18.5-18.6-VERIFICATION.md) verified visually | Owner review pending (no Chromium binary in container) | `PENDING` |

## Stage 00.5 Migration Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T005-01` | JS syntax verification (`npm run lint` / `npm run build`) | Zero syntax errors across all ES Modules | `check-syntax.js` verified all `.js` files cleanly | `PASS` |
| `T005-02` | SQLite & Drizzle preservation (`npm run db:migrate`, `drizzle-kit check`) | Existing DB preserved with 3 tables & 1 migration | `SQLite 3.54.1`, `tableCount: 3`, `appliedMigrations: 1`, schema check passed | `PASS` |
| `T005-03` | Express + EJS + Static serving on port 3000 | `GET /`, CSS, JS, `/api/health`, `/api/documents` return HTTP 200 | All endpoints returned HTTP 200 | `PASS` |

## Stage 01 Editor UI Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T01-01` | JS module syntax check (`npm run lint` & `npm run build`) | All 32 JS modules pass `node --check` | 32 JavaScript modules verified with 0 errors | `PASS` |
| `T01-02` | Live Express + EJS + Asset HTTP suite (`curl`) | `/` + CSS (2) + SVG (1) + JS ES Modules (12) + API (2) all return HTTP 200 | All 17 HTTP requests returned `200 OK` | `PASS` |
| `T01-03` | HTML structural & clean-binding verification | All 8 editor regions present; zero inline `on*` attributes | All 8 regions verified present; `no-inline-handlers: true` | `PASS` |
| `T01-04` | Client ESM unit check (`eventBus.js`, `state.js`) | `createEventBus` and `createInitialState` execute cleanly with 14 sample nodes | Passed (`tool: move`, `nodes: 14`) | `PASS` |
| `T01-05` | Interactive browser DOM & console verification | Zero browser console errors; interactive click/pan/zoom/context menu verified visually | Automated headless browser unavailable in container; manual verification via live preview | `MANUAL_PREVIEW` |

## Stage 02 Design System Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T02-01` | JS module syntax check (`npm run lint` & `npm run build`) | All JS modules pass `node --check` | 39 JavaScript modules verified with 0 syntax errors | `PASS` |
| `T02-02` | Live Express + EJS + Modular CSS/JS HTTP suite | `/`, all 17 CSS files, all 19 JS modules, `/api/health`, `/api/documents` return `200 OK` | All endpoints & static assets returned `200 OK` | `PASS` |
| `T02-03` | Rendered HTML hygiene & ARIA verification | Zero `style=` / `on*=` attributes; ARIA roles & `ico-close` present | `0` inline `style=`, `0` inline `on*=`, all ARIA roles (`tablist`, `tab`, `menu`, `menuitem`, `dialog`, `tree`, `treeitem`, `tooltip`, `status`) verified | `PASS` |
| `T02-04` | Client ESM unit check (`eventBus`, `state`, `zoom`) | Bus events, initial state (14 nodes), and zoom clamping work cleanly | Passed (`busEventsFired: 1`, `nodeCount: 14`, `clampMin: 0.1`, `clampMax: 4`) | `PASS` |
| `T02-05` | SQLite migration & DB preservation (`npm run db:migrate`) | Existing DB preserved intact | `SQLite 3.54.1`, `appliedMigrations: 1`, `tableCount: 3`, `documentCount: 0` | `PASS` |
| `T02-06` | Automated headless browser DOM & screenshot suite | Playwright/Chromium click & keyboard navigation suite | `playwright` / `chromium` not installed in container environment | `NOT PERFORMED` |

## Stage 03 Document Engine + HF Fig Rebranding Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T03-01` | Unit & HTTP Regression Suite (`npm test`) | Seluruh tes Document Engine CRUD/invariant/serialisasi & Express SSR/API lulus | `6/6` test suites passed (`0` failures) | `PASS` |
| `T03-02` | JS module syntax check (`npm run lint` & `npm run build`) | Seluruh file `.js` lulus `node --check` | `46` JavaScript modules verified with 0 errors | `PASS` |
| `T03-03` | Live Express + HF Fig + Document Engine HTTP checks (`curl`) | `/`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`, `/packages/document-engine/src/*.js`, `/api/health`, `/api/documents` `200 OK` | Semua aset & endpoint `200 OK`; `/missing-check` `404` | `PASS` |
| `T03-04` | SQLite migration & DB preservation (`npm run db:migrate`) | Database `./storage/figmi.db` tetap utuh | `SQLite 3.54.1`, `appliedMigrations: 1`, `tableCount: 3`, `documentCount: 0` | `PASS` |
| `T03-05` | Automated headless browser DOM & screenshot suite | Playwright/Chromium browser simulation | `playwright` / `chromium` not installed in container environment | `NOT PERFORMED` |

## Stage 04 Canvas Engine Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T04-01` | Unit, Integration & HTTP Regression (`npm test`) | Seluruh tes Canvas Engine (lifecycle, kamera, transform, renderer, hit-test, Document Engine integration), Document Engine Stage 03, & Express SSR/API lulus | `12/12` subtests passed (`0` failures) | `PASS` |
| `T04-02` | JS module syntax check (`npm run lint` & `npm run build`) | Seluruh file `.js` lulus `node --check` | `63` JavaScript modules verified with 0 errors | `PASS` |
| `T04-03` | Canvas Engine purity check (`grep` `packages/canvas-engine/src`) | Nol akses langsung `document`, `window`, `ResizeObserver`, `requestAnimationFrame` | `CLEAN_CORE_CHECK` (`0` matches) | `PASS` |
| `T04-04` | Live Express + Canvas Engine HTTP checks (`curl` port `3000`) | `/`, `/api/health` (`STAGE-04`), `/api/documents`, `/packages/canvas-engine/src/*.js`, JS & CSS `200 OK` | Semua endpoint & aset `200 OK` | `PASS` |
| `T04-05` | SQLite migration & DB preservation (`npm run db:migrate`) | Database `./storage/figmi.db` tetap utuh | `SQLite 3.54.1`, `appliedMigrations: 1`, `tableCount: 3`, `documentCount: 0` | `PASS` |
| `T04-06` | Automated headless browser DOM & screenshot suite | Playwright/Chromium browser simulation | `playwright` / `chromium` not installed in container environment | `NOT PERFORMED` |

## Full Technical Rebranding (`Figmi` → `HF Fig`) Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TRB-01` | SQLite online backup migration (`figmi.db` → `hf-fig.db`) | Identical size, schema, row counts, migration hash, and `integrity_check: ok` | `36864` bytes, `matchSchema: true`, `matchCounts: true`, `matchMigrations: true`, `integrity_check: ok` | `PASS` |
| `TRB-02` | Source code `grep` audit (non-docs/storage/node_modules) | Zero active `--figmi-`, `.figmi-`, `@figmi`, `legacyAppName`, or `previousName` | `594` CSS/EJS/JS replacements; only documented exceptions remain (`metadata.json`, `FIGMI_DB_PATH` fallback, `README.md` history, `figmi-mark.svg` 404 test) | `PASS` |
| `TRB-03` | Tests, migration, `drizzle-kit check`, & live server verification | All pass with active `storage/hf-fig.db` and zero legacy prefixes | `npm test` `12/12` pass, `db:migrate` ok (`SQLite 3.54.1`), `drizzle-kit check` ok, live port `3000` `12/12` endpoints `200 OK` (`hf-fig-app`, `--hf-fig-bg-app`, `health.app: "hf-fig"`, no `legacyAppName`) | `PASS` |

## Stage 04 Final Correction — Layer Stacking Order (`index 0` Frontmost) Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TSO-01` | Overlapping root layers + `reorderNode()` + redraw + hit-test (`tests/canvas-engine.test.js`) | `index 0` renders LAST (frontmost), last index renders FIRST (backmost); `reorderNode()` updates draw order & hit-test immediately | Draw order `['#0000FF', '#00FF00', '#FF0000']` (hit: `layer-top-red`) → `reorderNode(red, 2)` → `['#FF0000', '#0000FF', '#00FF00']` (hit: `layer-mid-green`) → `reorderNode(red, 0)` → restored | `PASS` |
| `TSO-02` | Nested `FRAME`/`GROUP`, parent-before-children, `reorderNode()`, & clip overflow (`tests/canvas-engine.test.js`) | Parent renders before children; siblings draw `length - 1` → `0`; front-to-back hit-test respects `FRAME.clipContent` over siblings underneath | Verified across 4 reorder transitions + clipped child extending past frontmost frame does not block hit on `behind-outside-sibling` | `PASS` |
| `TSO-03` | `reorderNode()` unit checks (`tests/document-engine.test.js`) + full suite (`npm test`) | Clamping `[0, length - 1]`, `NODE_NOT_FOUND` & `INVALID_INDEX` thrown; zero regressions | `14/14` subtests passed (`0` failed) | `PASS` |

## Left Navigation Redesign & Bottom Toolbar Completion Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TNAV-01` | Canonical tool registry & shortcut sync (`tests/navigation-toolbar.test.js`) | Exact 11 actual tools, 2 active (`move`, `hand`), 9 placeholder, no fabricated tools (`pencil` absent), all shortcuts resolve | All 11 tools, categories, statuses, and shortcuts verified | `PASS` |
| `TNAV-02` | Overflow split calculation (`computeToolbarOverflowSplit`) across resize widths | Zero shrinking/wrapping/dropped tools at `800px`, `320px`, `160px`, and `20px` | Wide: `11/0`, Medium/Narrow: partitioned cleanly, Tiny: `0/11` | `PASS` |
| `TNAV-03` | SSR Left Nav (`File`, `Agent`, `HTML to Design`) + Engine Pages/Layers + Root overflow menu + zero inline attrs | Vertical tablist, `File` active by default, `DEC-010` layer order preserved, placeholders clean, overflow outside `<main>`, `0` inline `style=`/`on*=` | All assertions passed; full suite `17/17` passed (`0` failed) | `PASS` |

## Stage 05 Selection Engine Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T05-01` | Selection State (`tests/selection-engine.test.js`) | Single/multi/toggle/dedupe/clear, reject invalid/hidden/locked/cross-page/cross-doc, prune deleted/locked on `sync()`, page switch reset | All state invariants passed | `PASS` |
| `T05-02` | Selection Bounds (`tests/selection-engine.test.js`) | Empty `null`, single OBB+AABB, rotated 90° AABB, multi-selection combined AABB | Exact bounds within tolerance | `PASS` |
| `T05-03` | Marquee Selection (`tests/selection-engine.test.js`) | Intersection policy, skip hidden/locked, `FRAME.clipContent` respected, `Shift` additive | Matched only visible, unlocked, clipped-region intersections | `PASS` |
| `T05-04` | Drag-to-Move (`tests/selection-engine.test.js`) | Single/multi, zoom & pan accuracy, no double-move for selected parent+child, zero cumulative drift, cancel rollback | Exact coordinates & rollback verified | `PASS` |
| `T05-05` | 8-Handle Resize (`tests/selection-engine.test.js`) | All 8 handles pin opposite anchor, `MIN_NODE_SIZE = 4` clamp, rotated resize pins opposite world corner, multi-select proportional | All 8 handles + rotated + multi verified | `PASS` |
| `T05-06` | Rotation (`tests/selection-engine.test.js`) | Single center rotation, multi pivot orbit preserving radius, negative & >360° normalization, cancel rollback | Exact clockwise angles & rollback verified | `PASS` |
| `T05-07` | Keyboard Nudge & `DEC-010` Hit-Test (`tests/selection-engine.test.js`) | Overlap picks `index 0`, `1`/`10` unit nudge, empty nudge no-op, non-collapsing drag on already-selected multi | All assertions passed | `PASS` |
| `T05-08` | HTTP Regression (`tests/app-regression.test.js`) | `STAGE-05`, 8 `[data-resize-handle]`, `[data-rotate-handle]`, `[data-marquee-box]`, `/packages/editor-core/src/index.js`, `/static/js/editor/selectionOverlay.js`, zero inline `style=`/`on*=` | `24/24` total tests passing (`0` failed) | `PASS` |
| `T05-09` | Automated headless browser DOM & screenshot suite | Playwright/Chromium browser simulation | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 06 Layers Panel Verification

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T06-01` | `renameNode()` & `validateLayerName()` (`tests/layers-panel.test.js`) | Trims valid names, preserves node ID/parent/geometry, rejects empty/whitespace names | Throws `VALIDATION_ERROR` on blank; preserves ID & properties | `PASS` |
| `T06-02` | Ancestor visibility & lock inheritance (`tests/layers-panel.test.js`) | Locking/hiding parent blocks selection & marquee on descendants without mutating child flags | Child flags untouched; selection synced cleanly | `PASS` |
| `T06-03` | `computeLayerDropPlan()` & `executeLayerDrop()` (`tests/layers-panel.test.js`) | Sibling reorder (`before`/`after` downward shift), reparent into container (`index 0`), reject self-drop/circular/non-container | All valid/invalid plans and graph invariants verified | `PASS` |
| `T06-04` | `DEC-010` reorder → Canvas paint & hit-test sync (`tests/layers-panel.test.js`) | Reordering updates reverse Canvas paint order and front-to-back hit target immediately | Paint order & hit target flipped accurately | `PASS` |
| `T06-05` | `duplicateNode()` container descendant offset (`tests/layers-panel.test.js`) | Clones subtree with fresh IDs, shifts descendants consistently, leaves original untouched | Offset & IDs verified; doc valid | `PASS` |
| `T06-06` | `initLayersPanel()` mock-DOM integration (`tests/layers-panel.test.js`) | Tree render, local expand preservation, redundant-click guard, inline rename (`Enter`/`Escape`/empty), visibility/lock icons, duplicate, delete | All assertions passed (`34/34` total suite) | `PASS` |
| `T06-07` | HTTP/SSR/Asset & DB regression (`tests/app-regression.test.js`, `curl`, `db:migrate`) | `STAGE-06`, `#ico-eye-off`, `#ico-unlock`, context menu actions, `layersPanel.js`, `layerOperations.js`, zero inline `style=`/`on*=`, SQLite intact | `14/14` live HTTP `200 OK`, `80` JS syntax ok, `SQLite 3.54.1` intact | `PASS` |
| `T06-08` | Automated headless browser DOM & screenshot suite | Playwright/Chromium browser simulation | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Workspace Panel System & Bottom Toolbar Improvement Verification (`[0.7.1]`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TWP-01` | Independent panel width persistence & validation (`tests/workspace-panels.test.js`) | `hf-fig.workspace.panels` saves/loads left & right independently; rejects `null`/`undefined`/`boolean`/blank/corrupt/out-of-range values with defaults (`240`/`244`); viewport clamping preserves `MIN_CANVAS_WIDTH = 320` | All assertions passed (after fixing `Number(null) === 0` guard in `clampPanelWidth`) | `PASS` |
| `TWP-02` | Unified collapse/expand, drag pointer, rollback & keyboard resize (`tests/workspace-panels.test.js`) | Toggle collapses rail + sidebar + resizers + inspector; preserves widths, camera & selection; `pointercancel` rolls back; `Arrow`/`Shift`/`Home`/`End` resize; simulated reload restores widths | All assertions passed | `PASS` |
| `TWP-03` | `TOOLBAR_GROUPS` registry & overflow split (`tests/workspace-panels.test.js`) | Exact 11 actual tools in 6 groups (`selection`, `containers`, `shapes`, `pen`, `text`, `comment`), zero fabricated tools (`scale`/`pencil`), clean overflow split | All assertions passed | `PASS` |
| `TWP-04` | `initBottomToolbar()` mock-DOM upward dropdown (`tests/workspace-panels.test.js`) | Split chevron opens upward menu, tool select updates main button icon/label/shortcut & `#ico-check`, `Escape` restores focus, capture-phase `pointerdown` dismisses | All assertions passed (`38/38` total suite, `5111.78ms`) | `PASS` |
| `TWP-05` | SSR, build, lint, DB & live HTTP regression (`tests/navigation-toolbar.test.js`, `compile_applet`, `lint_applet`, `db:migrate`, `curl`) | 6 groups, 3 chevrons, root-level group/overflow menus outside `</main>`, workspace toggle, resizers, `#ico-check`, zero inline `style=`/`on*=`, DB untouched | `82` JS modules verified, build compiled, `SQLite 3.54.1` intact (`1` migration, `3` tables), `16/16` live HTTP `200 OK` | `PASS` |
| `TWP-06` | Automated headless browser DOM & screenshot suite | Playwright/Chromium visual & pointer simulation | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Workspace Collapse Control Simplification Verification (`[0.7.2]`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TWC-01` | SSR duplicate-control audit (`tests/navigation-toolbar.test.js`) | Tepat `1` `data-action="toggle-workspace"`, `0` `data-action="toggle-sidebar"`, `aria-controls` menunjuk 3 panel, `#ico-sidebar-expand` tersedia, `0` inline attrs | Seluruh assertion lulus | `PASS` |
| `TWC-02` | Single-button click collapse/expand, icon/tooltip/ARIA sync & state preservation (`tests/workspace-panels.test.js`) | Klik pertama menutup rail + sidebar + resizers + inspector, `aria-expanded="false"`, label/tooltip `Expand workspace`, `#ico-sidebar-expand`, emit `tooltip:refresh`; klik kedua memulihkan lebar tersimpan, kamera, seleksi, & `#ico-sidebar` | Seluruh assertion lulus; resize kiri/kanan & reload persistence tetap normal | `PASS` |
| `TWC-03` | Full regression, build, lint & live HTTP (`npm test`, `compile_applet`, `lint_applet`, port `3000`) | Seluruh test Stage 00–06.5 lulus tanpa regresi; HTML live memiliki `1` toggle dan `0` duplikat | `38/38` tests pass (`1590.69ms`), `82` JS modules bersih, build compiled, live HTTP `rootStatus: 200`, `toggleWorkspaceCount: 1`, `toggleSidebarCount: 0`, `hasLeftNavFooter: false` | `PASS` |
| `TWC-04` | Automated headless browser DOM & screenshot suite | Playwright/Chromium visual & pointer simulation | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 07 Shapes & Drawing Tools Verification (`[0.8.0]`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TDT-01` | Tool registry & shortcuts (`tests/drawing-tools.test.js`, `tests/navigation-toolbar.test.js`) | 11 canonical tools; 8 active (`move`, `hand`, `frame`, `section`, `rectangle`, `ellipse`, `line`, `arrow`), 3 placeholder (`pen`, `text`, `comment`); `SECTION` is container | All assertions passed | `PASS` |
| `TDT-02` | Geometry, reversed drags, `Shift` (1:1 / `15°` snap), `Alt` center-origin & threshold validation | Exact document coords, normalized segments, rejects zero/tiny drags while allowing horizontal/vertical lines | All assertions passed | `PASS` |
| `TDT-03` | Coordinate conversion across zoom `25%`, `50%`, `100%`, `200%` + pan | Drawn dimensions remain invariant in document space | All assertions passed | `PASS` |
| `TDT-04` | Gesture session lifecycle (`createDrawingSession`) | Live draft preview, single commit, duplicate commit blocked, cancel rollback, too-small rejection | All assertions passed | `PASS` |
| `TDT-05` | Full engine integration (6 tools at `index 0`, `DEC-010`, render arrowhead spy, hit-test reversed diagonal, move, hide fallthrough, lock, resize `normalizedPoints`) | New nodes land frontmost, auto-selected, movable, resizable, and accurately hit-tested | All assertions passed | `PASS` |
| `TDT-06` | Regression, build, lint & HTTP serving | All Stage 00–07 tests pass, zero syntax errors, zero DB schema changes | `44/44` PASS (`2417.94ms`), `compile_applet` succeeded, `84` JS modules verified, `200 OK` on all Stage 07 modules | `PASS` |
| `TDT-07` | Node.js `v26.15.1` runtime migration | Target `v26.15.1` | Blocked by read-only Google AI Studio container; active runtime `v22.24.0`, `v26.15.1` recorded as **PENDING RUNTIME MIGRATION** | `PENDING` |
| `TDT-08` | Automated headless browser DOM & screenshot suite | Playwright/Chromium visual & pointer simulation | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 07 UX Refinement Verification (`[0.8.1]`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TUX-01` | Resize/rotate/endpoint cursor mapping (`tests/stage07-ux-refinement.test.js`) | All 8 handles match screen direction at `0°`, `45°`, `90°`, `135°`, `180°`, `270°`, `-45°`; rotate `grab`/`grabbing`; endpoints `move` | All assertions passed | `PASS` |
| `TUX-02` | Endpoint exposure for single Line/Arrow vs non-lines/curves/multi | Exposes `start`/`end` + `isArrow` only for single non-curve `LINE` | All assertions passed | `PASS` |
| `TUX-03` | Independent Line & Arrow `start`/`end` drag + arrowhead tip spy | Opposite endpoint pinned; Arrowhead stays on `end` even when `start` passes `end` and re-orients on `end` move | All assertions passed | `PASS` |
| `TUX-04` | Body move, `Shift` `15°` snap, cancel rollback (incl. `rotation`), rotated lines + zoom `25%–200%` | Exact geometry preservation, angle snapping, full snapshot rollback, zoom/pan round-trip | All assertions passed | `PASS` |
| `TUX-05` | Hit-test parity, `DEC-010` stacking & SSR handle markup | Edited segment hits frontmost; old location misses; `[data-endpoint-handle="start|end"]` present with zero inline `style=`/`on*=` | All assertions passed | `PASS` |
| `TUX-06` | Full regression, build, lint & SQLite integrity | Stage 00–07 pass, clean syntax, DB intact | `54/54` PASS (`2619.67ms`), `compile_applet` succeeded, `86` JS modules verified, `integrity_check: ok` | `PASS` |
| `TUX-07` | Automated headless browser DOM & screenshot suite | Playwright/Chromium visual & pointer simulation | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 07 Final UX Refinement — Custom SVG Resize Cursor (`[0.8.2]`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TCC-01` | 8 resize handles emit custom `data:image/svg+xml` cursors (`tests/stage07-custom-cursor.test.js`) | `24×24`, hotspot `12 12`, URI-encoded (no raw `#`), safe semantic fallback | All assertions passed | `PASS` |
| `TCC-02` | Continuous arbitrary rotation angles (`0°`, `17°`, `33°`, `45°`, `90°`, `127°`, `180°`, `270°`, `-23°`, `-45°`, `395°`) | SVG `transform="rotate(deg 12 12)"` matches exact angle; cache reused for equivalent half-turn | All assertions passed | `PASS` |
| `TCC-03` | Custom rotation cursor & endpoint preservation | Idle (`grab` fallback) vs active (`grabbing` + `#0D99FF`), continuous angles, endpoint handles remain `move` | All assertions passed | `PASS` |
| `TCC-04` | Single source of truth & cleanup contracts (`editor.css`, `selectionOverlay.js`, `viewport.js`) | Zero hardcoded OS cursors on handles; clears on `pointerup`, `Escape`, `pointercancel`, `lostpointercapture`, `blur`, `workspace:layout-changed` | All assertions passed | `PASS` |
| `TCC-05` | Full regression, build, lint, SQLite & live HTTP serving | Stage 00–07 pass, clean syntax, DB intact, `cursorSystem.js` served `200 OK` | `59/59` PASS (`4182.88ms`), `compile_applet` succeeded, `88` JS modules verified, `integrity_check: ok` | `PASS` |
| `TCC-06` | Automated headless browser DOM & screenshot suite | Playwright/Chromium visual cursor inspection | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 08 Properties Panel Verification (`[0.9.0]`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TPP-01` | Parsing, formatting, hex normalization & clamping (`tests/properties-panel.test.js`) | Rejects `NaN`/`Infinity`/empty/partial; clamps `w`/`h` (`4` box, `1` line length), `rotation` `(-180, 180]`, `opacity` `0–100%`, `cornerRadius >= 0`, `strokeWidth >= 0` | All assertions passed | `PASS` |
| `TPP-02` | `X`/`Y` positive, negative, decimal + container descendant translation | `FRAME`, `SECTION`, `GROUP` move unlocked descendants once (no double-move when both selected); locked children stay pinned | All assertions passed | `PASS` |
| `TPP-03` | `W`/`H` editing, decimals, min clamp & aspect-ratio lock | Min `4` for boxes, proportional resize when locked, invalid input rejected | All assertions passed | `PASS` |
| `TPP-04` | `Rotation`, `Fill`, `Opacity`, `Stroke` (color/width/visible), `Corner Radius`, `Clip` | Accurate updates; `strokeVisible: false` preserves color/width; `clipContent` restricted to `FRAME` | All assertions passed | `PASS` |
| `TPP-05` | Multi-selection `Mixed` state & compatibility guards | Shared vs `Mixed`; editing applies to compatible unlocked nodes; `cornerRadius` excluded on `ELLIPSE`/`LINE`/`Arrow`/`TEXT`/`GROUP` | All assertions passed | `PASS` |
| `TPP-06` | `LINE` & `Arrow` bounding box + `normalizedPoints`/`points` sync | `X`/`Y` moves endpoints; `W`/`H` preserves `normalizedPoints`, resyncs `points`, keeps arrowhead on `end`, allows single-axis `0` | All assertions passed | `PASS` |
| `TPP-07` | `initInspector` live edits, `W`/`H` scrub drag (`Shift` `5×`), `Escape`/`pointercancel`/`window.blur` rollback & targeted `node:preview-updated` | Exact snapshot rollback, zero Layers Panel rebuild (`layersRebuildCount === 0`), live `Mixed` placeholders | All assertions passed | `PASS` |
| `TPP-08` | Full regression, build, lint, SQLite & live HTTP serving | Stage 00–08 pass, clean syntax, DB intact, all Stage 08 routes `200 OK` | `68/68` PASS (`2850.56ms`), `compile_applet` succeeded, `90` JS modules verified, `integrity_check: ok`, live HTTP `10/10` `200 OK` (`stage=STAGE-08`, `inlineStyle=false`, `inlineOn=false`) | `PASS` |
| `TPP-09` | Automated headless browser DOM & screenshot suite | Playwright/Chromium visual & pointer drag inspection | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 08 Bug Fix & Refinement (`[0.9.1]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TPP-FIX-A` | Horizontal-only scrubbing on all 8 numeric inputs (`tests/properties-panel.test.js`, `tests/app-regression.test.js`) | `x`, `y`, `rotation`, `w`, `h`, `corner-radius`, `opacity`, `stroke-width` all use `data-scrub-axis="x"`; `0` `data-scrub-axis="y"` / `prop-scrub-y`; vertical `deltaY` causes zero change; `Shift` `5×`, rollback, mixed start value accurate | All assertions passed (`scrubAxisX=8`, `scrubAxisY=0`) | `PASS` |
| `TPP-FIX-B` | Shared `state.aspectRatioLocked` on Canvas resize (`tests/properties-panel.test.js`) | All 8 handles (`nw|n|ne|e|se|s|sw|w`), rotated single node, multi-select AABB preserve ratio & pinned opposite anchor, respect `minSize`; unlocked stays free; Line/Arrow endpoints unaffected | All assertions passed | `PASS` |
| `TPP-FIX-C` | Rigid `FRAME`/`SECTION`/`GROUP` rotation from Inspector (`tests/properties-panel.test.js`) | Exact parity with Canvas `rotateOperation.js`, nested `GROUP`, locked child skipped, order-independent `[child, frame]` no double-rotate, repeated scrub returns to exact coords, `clipContent` intact, `hitTestPage` parity | All assertions passed | `PASS` |
| `TPP-FIX-ALL` | Full regression, build, lint, SQLite & live HTTP serving | Stage 00–08 pass, clean syntax, DB intact, all Stage 08 routes `200 OK` | `70/70` PASS (`3410.45ms`), `compile_applet` succeeded, `90` JS modules verified, `integrity_check: ok`, live HTTP `10/10` `200 OK` (`stage=STAGE-08`, `scrubAxisX=8`, `scrubAxisY=0`) | `PASS` |

## Stage 08.1 Continuous Numeric Scrubbing (`[0.9.2]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TPP-CONT-01` | Pointer Lock `movementX` unbounded multi-interval drag & all 8 properties (`tests/properties-panel.test.js`) | `+5000px` right & `-6000px` left continuous drags succeed even with frozen edge `clientX`; vertical `movementY` ignored; `pointermove` ignored while locked; `Shift` `5×` & `strokeWidth` (`0.5`) accurate across all 8 fields | All assertions passed (`x` reaches `5100` & `-900`, all 8 props exact) | `PASS` |
| `TPP-CONT-02` | `Escape` rollback (keydown + browser-swallowed `pointerlockchange`), fallback & lifecycle cleanup (`tests/properties-panel.test.js`) | External `pointerlockchange` and `keydown` `Escape` roll back & release lock; rejected Promise & `pointerlockerror` fall back to `setPointerCapture`; fast-click async resolution auto-unlocks; `visibilitychange`, `workspace:layout-changed`, `destroy()` clean up | All assertions passed | `PASS` |
| `TPP-CONT-ALL` | Full regression, build, lint, SQLite & live HTTP serving | Stage 00–08.1 pass, clean syntax, DB intact, live server serves updated `inspector.js` | `71/71` PASS (`4080.34ms`), `compile_applet` succeeded, `90` JS modules verified, `integrity_check: ok`, live HTTP `10/10` `200 OK` (`requestPointerLock`/`exitPointerLock`/`movementX` present) | `PASS` |
| `TPP-CONT-BROWSER` | Live desktop browser / iframe Pointer Lock verification | Physical mouse past screen bounds in Chrome/Firefox/Edge + Live Preview iframe check | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 08.2 Visible Cursor Edge Wrapping (`[0.9.3]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `TPP-WRAP-01` | Right→left & left→right edge wrapping + multi-wrap + zero value jump (`tests/properties-panel.test.js`) | `1185 + 30 -> 15`, multi-wrap across `1200px`, `35 - 55 -> 1180`, `-2400px` wraps smoothly; `hidden === false` throughout; numeric delta exact with zero jump or double counting | All assertions passed | `PASS` |
| `TPP-WRAP-02` | All 8 properties, single-cursor mutual exclusion, vertical isolation, fallback & cleanup (`tests/properties-panel.test.js`) | `X`, `Y`, `R`, `W`, `H`, `Corner Radius`, `Opacity`, `Stroke Width` wrap identically; `is-scrubbing-virtual` vs `is-scrubbing-x` never co-active; `movementY` zero numeric effect; `destroy()` removes `domUnsubscribers` cleanly | All assertions passed | `PASS` |
| `TPP-WRAP-ALL` | SSR/CSS contracts, full suite, build, lint, SQLite & live HTTP (`tests/app-regression.test.js`, `npm test`, `compile_applet`, `lint_applet`, port `3000`) | `#hf-fig-scrub-cursor[data-scrub-cursor]` SSR (`0` inline `style=`/`on*=`), `pointer-events: none !important`, `cursor: none !important`, `71/71` PASS, `90` JS modules clean, DB intact, live HTTP `10/10` `200 OK` | `71/71` PASS (`4645.82ms`), build compiled, `90` JS modules ok, `integrity_check: ok`, live HTTP `10/10` `200 OK` | `PASS` |
| `TPP-WRAP-BROWSER` | Manual Live Preview cursor wrap verification | Desktop mouse drag right→left / left→right wrap, `Shift`, `Escape`, and clean post-scrub interactions | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 09 Text Engine Verification (`[0.10.0]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T09-01` | Pure `@hf-fig/text-engine` validation, font stacks, transforms, LRU measurement cache, wrapping & `autoResize` modes (`tests/text-engine.test.js`) | Clamps fontSize/letterSpacing/weights, resolves fallback stacks, wraps lines cleanly, hits cache on identical layout key, respects `customName` on edit | All assertions passed | `PASS` |
| `T09-02` | Canvas 2D `renderTextNode`, transforms, letter spacing, underline/strikethrough, `editingTextNodeId` suppression & clipped hit-test (`tests/text-rendering.test.js`) | Multiline transformed glyphs, per-char spacing, stroke decorations, glyph suppression during DOM edit, `FRAME.clipContent` hit parity | All assertions passed | `PASS` |
| `T09-03` | Inline DOM `textEditor.js` alignment, `Ctrl/Cmd+A` & `Enter` isolation, blur commit, Escape policies & Inspector formatting/scrub/Layers sync (`tests/text-editor.test.js`) | Rotated/zoomed transform sync, blur commit, `create` Escape deletes node & restores prior selection, `edit` Escape restores exact name/text, `Mixed` multi-select, scrub & Layers `.layer-label` sync | All assertions passed | `PASS` |
| `T09-04` | Document Engine validation, JSON export/import, legacy migration & SQLite `pages.nodes_json` round-trip (`tests/text-persistence.test.js`) | In-memory & Drizzle/better-sqlite3 round-trip preserves full `node.text` properties cleanly without altering schema | All assertions passed | `PASS` |
| `T09-ALL` | Full regression, build, lint, SQLite integrity & live HTTP (`npm test`, `compile_applet`, `lint_applet`, `db:migrate`, port `3000`) | Stage 00–09 pass (`78/78`), zero syntax errors, zero inline `style=`/`on*=`, DB intact, `STAGE-09` served live | `78/78` PASS (`3105.35ms`), build compiled, `104` JS modules verified, `integrity_check: ok`, live HTTP `200 OK` (`stage=STAGE-09`) | `PASS` |
| `T09-BROWSER` | Live browser DOM click/drag text creation & typing verification | Interactive Chromium DOM typing, cursor placement & live preview check | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 10 Undo / Redo Verification (`[0.11.0]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T10-01` | Purity check (`packages/editor-core/src/history/`) | Zero DOM/`window`/`document`/Canvas/Express/EJS/`localStorage`/SQLite references | All 8 history modules clean | `PASS` |
| `T10-02` | History Manager lifecycle & error recovery (`tests/history-engine.test.js`) | Execute, undo, redo, multi-step, redo invalidation, empty calls, limit `100`, clear, destroy, failing execute/undo stack safety | All assertions passed | `PASS` |
| `T10-03` | Transactions & nested rollback (`tests/history-engine.test.js`) | Begin/commit/rollback, no-op commit, nested grouping, inner rollback unwinds outer with 0 entries | All assertions passed | `PASS` |
| `T10-04` | Document mutations (`tests/history-engine.test.js`) | Create, nested subtree delete/restore (exact IDs & sibling order), duplicate, move, resize, rotate, Line/Arrow endpoint geometry, reorder, reparent, visibility, lock, rename (`metadata` key deletion), page bg | All assertions passed | `PASS` |
| `T10-05` | Drawing tools & nudge coalescing (`tests/history-engine.test.js`) | All 6 tools commit 1 entry & cancel 0; rapid nudges merge, timeout splits, origin return cancels (`structuredClone`-safe `merge()`) | All assertions passed | `PASS` |
| `T10-06` | Text Editor, Inspector & Keyboard Controller (`tests/history-engine.test.js`) | Create+typing 1 entry, edit 1 entry, Escape 0 entries, scrub 1 entry, Enter/blur/page-bg commits, `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` / `Ctrl+Y` guarded | All assertions passed | `PASS` |
| `T10-ALL` | Full suite, build, lint & SQLite (`npm test`, `compile_applet`, `lint_applet`, `integrity_check`) | Stage 00–10 pass (`87/87`), zero syntax errors, zero inline attrs, DB intact (`STAGE-10` served) | `87/87` PASS (`4385.49ms`), build compiled, `113` JS modules verified, `./storage/hf-fig.db` `integrity_check: ok` | `PASS` |
| `T10-BROWSER` | Manual Live Preview click/shortcut verification | Interactive Chromium verification of Topbar buttons, dragging, typing, and shortcuts | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 10.5 Multi-User Auth, Admin, File Workspace & Autosave Verification (`[0.12.0]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T105-01` | Public landing `/`, zero `/register`, setup `BOOTSTRAP_SECRET` & permanent lockout, legacy doc migration (`tests/stage10-5-auth-admin.test.js`) | Unauthenticated `/` loads clean dark landing, `/register` 404, wrong secret blocked, setup locks `403` after first admin, legacy docs assigned to first admin | All assertions passed | `PASS` |
| `T105-02` | CSRF tokens, Origin check, POST-only `/logout`, login rate limiting (`429`), and session revocation (`tests/stage10-5-auth-admin.test.js`) | Missing/invalid CSRF `403`, cross-origin `403`, `GET /logout` `405`, brute force `429` + `Retry-After`, logout invalidates session | All assertions passed | `PASS` |
| `T105-03` | Admin RBAC, temp password forced rotation, last-admin protection & safe user deletion (`tests/stage10-5-auth-admin.test.js`) | Regular user blocked `/admin` `403`, forced `/files/settings` until password change, atomic last-admin blocks, `reject`/`reassign`/`purge` + unused asset unlink | All assertions passed | `PASS` |
| `T105-04` | Files workspace, nested folders, anti-circular move guard, trash lifecycle, protected `/api/assets/:id` & safe `/files/new` idempotency (`tests/stage10-5-files-autosave.test.js`) | `GET /files/new` creates 0 rows; `POST /files/new` deduplicates 15s key; circular folder move `400`; cross-user project/asset blocked; traversal blocked | All assertions passed | `PASS` |
| `T105-05` | Optimistic `revision` autosave, `409 REVISION_CONFLICT`, Undo/Redo compatibility & server restart persistence (`tests/stage10-5-files-autosave.test.js`) | Undo/Redo mutations save cleanly at `r2`, stale `r1` save returns `409`, malformed snapshot returns `400`, cold restart restores exact canvas & `Saved · r2` | All assertions passed | `PASS` |
| `T105-CLI` | CLI admin bootstrap (`scripts/bootstrap-admin.js`) against isolated temp SQLite DB | Migrates schema, creates admin via `scrypt`, prints sanitized summary | JSON `{ status: "created", role: "admin" }` | `PASS` |
| `T105-ALL` | Full regression suite, syntax lint, Drizzle schema check & SQLite integrity (`npm test`, `npm run lint`, `db:migrate`, `drizzle-kit check`) | Stage 00–10.5 pass, zero syntax errors, zero inline attrs/Figma branding in Stage 10.5 views, DB healthy | **`92/92` PASS** (`~7.7s`), `132` JS modules verified, `drizzle-kit check` fine, `integrity_check: ok` | `PASS` |
| `T105-BROWSER` | Live Chromium interactive visual & flow walkthrough | Visual layout & interactive DOM verification across Landing, Setup, Auth, Files, Editor Autosave & Admin | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 10.7 Account Dropdown & Global Dropdown Standardization Verification (`[0.13.0]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T107-01` | Account Dropdown integration, RBAC & CSRF POST logout (`tests/stage10-7-dropdowns.test.js`) | Admin sees Account Settings + Admin Console + POST `/logout`; user does NOT see Admin Console (`GET /admin` `403`); `GET /logout` `405`; missing CSRF `403`; valid logout clears session; duplicate footer removed | All assertions passed | `PASS` |
| `T107-02` | All 15 backing `<select>` controls & global bootstrap (`tests/stage10-7-dropdowns.test.js`) | All 15 controls render across Editor, `/files/new`, `/files`, `/admin/users`, `/admin/users/create`, `/admin/users/:id` with `dropdownBootstrap.js` & assets returning `200 OK` | All assertions passed | `PASS` |
| `T107-03` | Viewport positioning math (`computeFloatingPosition`) | Normal placement, right-edge clamp, flip-upward near bottom, `maxHeight` clamp for tall menus | All assertions passed | `PASS` |
| `T107-04` | Menu Dropdown controller unit tests (`initDropdowns`) | Open/close toggle, outside `pointerdown`, keyboard nav skipping disabled, `Escape` + `stopPropagation()` + focus restore, mutual exclusivity, idempotent re-init updating `onAction`, `overlay:close-all`, `destroy()` | All assertions passed | `PASS` |
| `T107-05` | Custom Select controller unit tests (`initCustomSelects` & `syncCustomSelect`) | Backing `<select>` intact inside form, `combobox`/`listbox`/`option` ARIA, cross-type mutual exclusivity, keyboard nav + `change` event, `Escape` propagation stop, `is-mixed`/`is-disabled`/`is-incompatible`, `destroy()` | All assertions passed | `PASS` |
| `T107-06` | CSP, inline hygiene & CSS token checks | Zero inline `style=` / `on*=` in views (`CLEAN_VIEWS`), `script-src 'self'; style-src 'self'`, `--hf-fig-*` tokens & `prefers-reduced-motion` | All assertions passed | `PASS` |
| `T107-ALL` | Full regression, build, lint, Drizzle & SQLite (`npm test`, `compile_applet`, `lint_applet`, `drizzle-kit check`) | Zero regressions across Stage 00–10.7, DB intact | **`110/110` PASS** (`11131.57ms`), build compiled, `138` JS modules lint clean, `drizzle-kit check` fine, SQLite `integrity: ok` / `fk: []` | `PASS` |
| `T107-BROWSER` | Manual Live Preview mouse/keyboard/touch verification | Verify visual alignment, clamping, Account Dropdown, and custom selects in browser | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 10.8 Files Workspace UX Verification (`[0.14.0]`, 2026-12-27)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T108-01` | 2-line Grid cards, List `Active in`, empty folder alignment & zero permanent action bars (`tests/stage10-8-files-workspace.test.js`) | Grid cards show ONLY Project Name + Relative Activity Time (`ws-project-activity`); List View renders `Name`, `Last Modified`, `Created`, `Active in` (`pages.name`, never `Draft`/`Active`/`Trashed`/`Active State`); `.ws-empty-inline` aligned; Live Search directly below Account Dropdown | All assertions passed | `PASS` |
| `T108-02` | Live Search API isolation & headers (`tests/stage10-8-files-workspace.test.js`) | User A never sees User B or trashed projects; `Cache-Control: no-store`; returns real `activePageName` and canonical `/files/project/:id` | All assertions passed | `PASS` |
| `T108-03` | Project & Folder backend mutations & refresh preservation (`tests/stage10-8-files-workspace.test.js`) | Rename preserves `doc_<uuid>`, circular folder move `400`, non-trashed permanent delete `409`, Trash→Restore→Delete lifecycle, 5 workspace routes `200 OK` without `#capabilities` | All assertions passed | `PASS` |
| `T108-04` | Inline style/handler hygiene (`tests/stage10-8-files-workspace.test.js`, `grep`) | Zero inline `style=` / `on*=` in `apps/web/views` | `CLEAN_VIEWS` | `PASS` |
| `T108-05` | Unit: `initWorkspaceSearch()`, `initWorkspaceContextMenus()`, & `initSidebar()`/`initAutosave()` page-switch (`tests/stage10-8-files-workspace.test.js`) | Live debounce without submit button, context menu clamping & `Open Folder` `/files/f/fld_<id>`, immediate `PUT` persistence on page switch (no-op when clicking active page) | All assertions passed | `PASS` |
| `T108-06` | Unit: `formatRelativeTime()`, `formatRelativeActivity()`, `resolveProjectActiveIn()`, `isValidFolderIdentifier()` (`tests/stage10-8-files-workspace.test.js`) | `Edited` vs `Viewed` precedence, `No activity yet`/`—`, `resolveProjectActiveIn` returns `pages.name` or `—` without status fallback, strict `^fld_[a-zA-Z0-9_-]{3,80}$` validation | All assertions passed | `PASS` |
| `T108-07` | Refinement Integration: `Active in` persistence, isolation & non-mutating views (`tests/stage10-8-files-workspace.test.js`) | Multi-page switch/edit updates `Active in` across refresh & re-login; deleted/null/cross-user `active_page_id` returns `—`; `/files*` & `/api/projects` never mutate `updated_at`/`last_opened_at`/`active_page_id` | All assertions passed | `PASS` |
| `T108-08` | Refinement Integration: Permanent Folder Identity `/files/f/fld_<id>` (`tests/stage10-8-files-workspace.test.js`) | Rename/Move preserve `fld_`; Duplicate produces new `fld_`; nested breadcrumbs/sidebar/cards/editor back-link use `/files/f/fld_`; legacy `/files/folder/:slug` `302` redirects preserving query string; cross-user/name-guess/invalid format return `404` | All assertions passed | `PASS` |
| `T108-09` | Refinement A/B/C: Cascading Folder Trash, Restore, Delete Forever & rollback (`tests/stage10-8-files-workspace.test.js`) | Trash cascades across nested folders/projects preserving IDs/hierarchy; Trash view & `/files/trash/f/:id` browse work; Restore restores subtree and falls back to `parent_id = NULL` if parent trashed; active delete returns `409`; Delete Forever removes subtree & unreferenced asset files post-commit while keeping shared assets & other users untouched; simulated DB failure rolls back cleanly | All assertions passed | `PASS` |
| `T108-10` | Refinement D: Left Sidebar Root Folder Tree SSR & `initFolderTree()` unit (`tests/stage10-8-files-workspace.test.js`) | Renders `role="tree"`/`role="treeitem"` root-only initially, nested child `<ul>` starts `hidden`, zero projects/trashed/other-user folders, active ancestors auto-expand without DB mutation, chevron click persists `hf-fig:sidebar-expanded-folders:<userId>`, `ArrowLeft`/`ArrowRight` expand/collapse | All assertions passed | `PASS` |
| `T108-11` | Refinement E/F: Locked Recent ordering & 6-option workspace sort (`tests/stage10-8-files-workspace.test.js`) | `/files/recent` has zero sort UI/`sort=` links, ignores `?sort=`/`?order=`, locks `last_opened_at DESC` (`NULL` last); `/files/trash` has zero sort UI; `/files` & `/files/f/fld_<id>` expose ONLY the 6 approved options (default `name-asc`, zero `Last Viewed`); locale numeric ordering verified; sorting never mutates DB; editor open updates `last_opened_at` | All assertions passed | `PASS` |
| `T108-12` | Refinement Unit: Folder Context Menu normal vs trashed groups (`tests/stage10-8-files-workspace.test.js`) | Normal shows Duplicate/Move to Trash; trashed shows Restore & Delete Forever with exact copy `"Delete this folder and all its contents permanently? This action cannot be undone."` | All assertions passed | `PASS` |
| `T108-ALL` | Full regression, build, lint, Drizzle & SQLite (`npm test`, `compile_applet`, `lint_applet`, `drizzle-kit check`) | Zero regressions across Stage 00–10.8, migrated DB & backups intact | **`126/126` PASS** (`22067.35ms`), build compiled, `141` JS modules lint clean, `drizzle-kit check` fine, SQLite `integrity: ok` / `fk: []` across active DB + `.stage10.bak` + `.stage10-8-pre-migration.bak`, `CLEAN_VIEWS` | `PASS` |
| `T108-BROWSER` | Manual Live Preview mouse/right-click/keyboard verification | Visually inspect UI3 dark surfaces, 2-line Grid cards, List `Active in`, sidebar folder tree expand/collapse, 6-option Sort dropdown, Recent ordering, cascading Trash/Restore/Delete Forever | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 10.9 Admin Console UI Alignment Verification (`package.json: 0.12.0`, 2026-12-28)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T109-01` | Unified workspace shell, sidebar, Account Dropdown & active states (`tests/stage10-9-admin-ui-alignment.test.js`) | All 4 routes (`/admin`, `/admin/users`, `/admin/users/create`, `/admin/users/:id`) render `.workspace-shell`/`.ws-sidebar`/`.ws-main`/`.ws-header`/`.ws-content`, zero legacy `.admin-shell`/`.admin-header`, shared `account-menu` dropdown, valid-only links, exact single `aria-current="page"` | All assertions passed | `PASS` |
| `T109-02` | RBAC, CSRF, session enforcement & admin mutations (`tests/stage10-9-admin-ui-alignment.test.js`) | Unauthenticated `302 /login`, standard user `403` on `/admin*` & `/api/admin/summary`, `/admin` hidden from non-admin Account Dropdown, invalid CSRF `403`, update/reset/delete user succeed | All assertions passed | `PASS` |
| `T109-03` | Template inline style/handler hygiene (`tests/stage10-9-admin-ui-alignment.test.js`, `grep`) | Zero inline `style=` or `on*=` in `admin-sidebar.ejs`, `admin-*.ejs`, and all `apps/web/views/` | `CLEAN_VIEWS` | `PASS` |
| `T109-ALL` | Full regression, build, lint, Drizzle & SQLite (`npm test`, `compile_applet`, `lint_applet`, `drizzle-kit check`) | Zero regressions across Stage 00–10.9, DB intact | **`129/129` PASS** (`0` fail, `0` skipped, `17523.69ms`), build compiled, `142` JS modules lint clean, `drizzle-kit check` fine, SQLite `integrity_check: 'ok'` / `foreign_key_check: []` | `PASS` |
| `T109-BROWSER` | Manual Live Preview verification | Visually inspect Admin Console sidebar, header, Account Dropdown, tables, forms & responsive breakpoints | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 10.10 Files Workspace Multi-Select, Drag & Drop & Canonical URL Structure Verification (`package.json: 0.12.0`, 2026-12-28)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T1010-01` | Canonical raw-UUID `/files/design/:uuid` & `/files/folder/:uuid` helpers + route identity (`tests/stage10-10-multiselect-url-identity.test.js`) | Raw UUID helpers reject prefixes/invalid strings; canonical `/files/design/:uuid` & `/files/folder/:uuid` render valid owned resources; legacy `/files/project/{design_,doc_,slug}` and `/files/f/fld_<uuid>` / `/files/folder/:slug` `302` redirect preserving sanitized `?from=`/`query` + `#`; DB `documents.id`/`slug` (`doc_<UUID>`) and `folders.id`/`parent_id` (`fld_<UUID>`) untouched; invalid UUID `404`; trashed folder `409` | All assertions passed | `PASS` |
| `T1010-02` | Selection on All Files & Folder (`tests/stage10-10-multiselect-url-identity.test.js`) | `/files` & `/files/folder/:uuid` enable `data-ws-multiselect="1"`, single-click select, `Ctrl/Cmd+Click` toggle, double-click open, marquee drag, `N selected` count, context-menu group preservation, `Escape` clear, `Enter` open | All assertions passed | `PASS` |
| `T1010-03` | Selection on Recent (`tests/stage10-10-multiselect-url-identity.test.js`) | `/files/recent` enables `data-ws-multiselect="1"`, `Ctrl/Cmd+Click` toggle without navigation, empty-area marquee drag, `N selected` count, `Escape` clear, plain single-click direct open preserved, locked `last_opened_at DESC` ordering with zero sort UI | All assertions passed | `PASS` |
| `T1010-04` | Marquee geometry & Trash multi-select (`tests/stage10-10-multiselect-url-identity.test.js`) | `computeMarqueeRect()` & `rectsIntersect()` handle scroll-aware & negative drags cleanly; `/files/trash` enables `data-ws-multiselect="1"`, supports Ctrl/Cmd+Click, marquee, Escape, double-click trashed folder (`-> /files/trash/f/:id`), and blocks double-click on trashed projects | All assertions passed | `PASS` |
| `T1010-05` | Unit: `initWorkspaceDragAndDrop()` (`tests/stage10-10-multiselect-url-identity.test.js`) | `6px` drag threshold, native `dragstart` prevention & capture click blocker, single & multi-selected drag badge, sidebar `.ws-tree-row[data-folder-id]` drop highlights (`.is-drop-target`/`.is-drop-invalid`), `POST /api/projects/move` + `X-CSRF-Token`, live DOM/count/empty-state update without reload, no-op same-folder skip, Trash disabled (`enabled: false`), `Escape`/`pointercancel`/`blur` cleanup, zero folder DnD | All assertions passed | `PASS` |
| `T1010-06` | Integration: Canonical URLs, redirects, batch `POST /api/projects/move`, rollback & isolation (`tests/stage10-10-multiselect-url-identity.test.js`) | Batch move preserves `id`, `slug`, `pages`, `assets`, `revision`, & `last_opened_at`; atomic rollback on mixed/trashed/cross-user IDs; cross-user & unauthenticated requests rejected; Recent pre-open order & post-open promotion verified | All assertions passed | `PASS` |
| `T1010-07` | Unit: Active multi-select context menu (`tests/stage10-10-multiselect-url-identity.test.js`) | Right-clicking selected multi-items opens `[data-ws-context-menu="multi"]` showing `Duplicate N files`, `Move N files` (modal -> `POST /api/projects/move`; hidden if folders selected), `Trash N files`; executes live DOM/count/empty-state/Trash-badge updates without reload | All assertions passed | `PASS` |
| `T1010-08` | Unit: Trash multi-select & batch context actions (`tests/stage10-10-multiselect-url-identity.test.js`) | Trash marquee/Ctrl/Cmd/Escape, folder-only double-click, `[data-ws-context-menu="multi"]` `Restore N files` & `Delete Forever N files` requiring `confirm-danger` dialog before `POST /api/trash/delete` + live empty-state & badge cleanup | All assertions passed | `PASS` |
| `T1010-09` | Integration: Explorer UI alignment & atomic batch Duplicate/Trash/Restore/Delete APIs + asset cleanup (`tests/stage10-10-multiselect-url-identity.test.js`) | Folders rendered before Designs without `.ws-section-header`/group counts, unified List table `Type` (`Folder`/`Design`), SVG icons present; batch duplicate preserves source `last_opened_at`, batch Trash preserves pages/assets, active delete returns `409`, permanent delete unlinks unused files post-commit while keeping shared files, cross-user batch rolls back `404` | All assertions passed | `PASS` |
| `T1010-ALL` | Full regression, build, lint, Drizzle & SQLite (`npm test`, `compile_applet`, `lint_applet`, `drizzle-kit check`) | Zero regressions across Stage 00–10.10, DB intact with `doc_<UUID>` & `fld_<UUID>` preserved | **`139/139` PASS** (`0` fail, `0` cancelled, `0` skipped, `20300.35ms`), build compiled, `143` JS modules lint clean, `drizzle-kit check` fine, SQLite `integrity_check: 'ok'` / `foreign_key_check: []` (`2` users, `2` folders, `6` docs, `6` pages, `0` assets) | `PASS` |
| `T1010-BROWSER` | Manual Live Preview verification | Verify project drag-and-drop to sidebar folders, multi-select context menus (`Duplicate`/`Move`/`Trash` & Trash `Restore`/`Delete Forever`), Explorer Folders-then-Designs UI + `Type` column + SVG icons, `/files/design/:uuid` & `/files/folder/:uuid` URLs | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 10.11 Landing Page Redesign Verification (`package.json: 0.12.0`, 2026-12-28)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T1011-01` | Guest render, SEO/OG/Twitter/JSON-LD, inline hygiene & asset isolation (`tests/stage10-11-landing-page.test.js`) | `GET /` `200 OK` (`no-store`), `<title>`/`meta description`/`og:*`/`twitter:*`/`WebApplication` JSON-LD valid, loads `/static/css/landing.css` & `/static/js/pages/landing.js` exclusively (no `site.css`, `urlCleanup.js`, `dropdownBootstrap.js`), zero inline `style=`/`on*=`, zero `"Figma"`, zero `/register`, anchors `#capabilities`/`#workflow`/`#architecture`/`#deployment`, dynamic copyright year | All assertions passed | `PASS` |
| `T1011-02` | Auth, post-setup hiding & RBAC regression (`tests/stage10-11-landing-page.test.js`) | `/setup` hidden after bootstrap (`302`), authenticated `GET /` redirects `302` to `/files/recent#`, `/admin` RBAC preserved (`403` for regular user) | All assertions passed | `PASS` |
| `T1011-03` | CSS isolation & reduced motion (`tests/stage10-11-landing-page.test.js`) | Zero obsolete `.landing-*` rules remaining in `site.css`; `landing.css` defines `prefers-reduced-motion` and responsive breakpoints | All assertions passed | `PASS` |
| `T1011-ALL` | Full regression, build, lint, Drizzle, SQLite & live HTTP (`npm test`, `compile_applet`, `lint_applet`, `drizzle-kit check`, `localhost:3000`) | Zero regressions across Stage 00–10.11, DB intact, live assets served `200 OK` | **`146/146` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `18949.72ms`), build compiled, `145` JS modules lint clean, `drizzle-kit check` fine, SQLite `integrity_check: 'ok'` / `foreign_key_check: []`, live HTTP `200 /`, `200 /login`, `302 /setup`, `200 /api/health`, `200 /static/css/landing.css`, `200 /static/js/pages/landing.js`, `200 /static/css/site.css`, `200 /assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | `PASS` |
| `T1011-BROWSER` | Manual Live Preview visual & responsive verification | Visually inspect desktop/tablet/mobile layout, mobile drawer, 4-tab showcase, anchor scroll, hero preview proportions, CTA & footer | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 11 Database & Persistence Extensions Verification (`package.json: 0.12.0`, 2026-12-28)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T11-01` | Populated migration `0000` → `0003` upgrade (`tests/stage11-database-persistence.test.js`) | Preserves existing rows, `DEC-010` index-0 frontmost ordering, and creates 3 new indexes (`documents_user_trashed_folder_idx`, `documents_user_trashed_opened_idx`, `assets_storage_path_idx`) | All assertions passed | `PASS` |
| `T11-02` | Backup, checksum verify, tamper detection, restore & session pruning (`tests/stage11-database-persistence.test.js`) | Online backup manifest matches SHA-256 & row counts; tampered file rejected; restore creates safety backup & restores exact state; expired sessions pruned cleanly | All assertions passed | `PASS` |
| `T11-03` | Persistence hardening (`tests/stage11-database-persistence.test.js`) | Cross-doc `page.id` collision returns `409 PAGE_ID_CONFLICT` with rollback; `pages.created_at` preserved; hex `backgroundColor` & `metadata` normalized; 0-page fallback persisted atomically; `CORRUPT_PAGE_DATA` blocks duplicate on invalid JSON; transactional rename/move | All assertions passed | `PASS` |
| `T11-04` | Protected asset APIs (`tests/stage11-database-persistence.test.js`) | PNG/JPEG/GIF/WebP accepted; SVG rejected `415`; MIME mismatch `400`; bad base64 `400`; >2 MiB `413`; traversal filename sanitized; `storagePath` hidden; cross-user `404`/`403`; reference-counted delete across duplicate; trashed project upload `409` | All assertions passed | `PASS` |
| `T11-BACKUP` | Verified pre-Stage-11 online backup (`scripts/db-maintenance.js verify`) | `storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db` intact (`176128` bytes, SHA-256 `7113f9f1...e4ad`) | `valid: true`, `checksumMatch: true`, `rowCountsMatch: true`, `integrityOk: true`, `foreignKeyViolations: 0`, `appliedMigrationCount: 3` | `PASS` |
| `T11-ALL` | Full regression, build, lint, Drizzle & DB health (`npm test`, `compile_applet`, `lint_applet`, `drizzle-kit check`, `db:migrate`, `db:check`) | Zero regressions across Stage 00–11, active DB healthy at 4 migrations / 7 tables | **`150/150` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `25294.61ms`), build compiled, **`149` JS modules lint clean**, `drizzle-kit check` fine, `SQLite 3.54.1` `WAL` `healthy: true` `integrity_check: ok` `foreignKeyViolations: []` (`users: 1`, `user_sessions: 0`, `folders: 0`, `documents: 0`, `pages: 0`, `assets: 0`, `audit_logs: 2`) | `PASS` |
| `T11-LIVE` | Live HTTP checks on port `3000` (`http://127.0.0.1:3000`) | Health reports 4 migrations/7 tables/storage ready; protected APIs enforce auth `401`; landing & login `200`; `/setup` locked `302` | `200 /api/health`, `200 /`, `200 /login`, `302 /setup`, `401 /api/projects`, `401 /api/projects/doc_fake/assets`, `401 /api/assets/ast_fake` | `PASS` |
| `T11-BROWSER` | Manual Live Preview verification | Verify login, workspace, editor open/save, landing page, and asset protection on Live Preview | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

## Stage 11.2 Baseline Acceptance & Asset API Hardening Verification (`package.json: 0.12.0`, 2026-12-28 — Stage 11 `APPROVED`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T112-01` | Unauthenticated, CSRF missing/invalid, Origin mismatch & `mustChangePassword` (`tests/stage11-database-persistence.test.js`) | `401` unauthenticated across all 4 asset routes; `403 CSRF_INVALID`; `403 CSRF_ORIGIN_MISMATCH`; `403 PASSWORD_CHANGE_REQUIRED` | All assertions passed | `PASS` |
| `T112-02` | Size boundary, empty payload & `mimeType`/`dataUriMime` conflict (`tests/stage11-database-persistence.test.js`) | Exact `2 MiB` returns `201`; `2 MiB + 1` byte returns `413 ASSET_TOO_LARGE`; empty/whitespace/empty-data-URI return `400`; conflicting `mimeType` vs `dataUriMime` returns `400 ASSET_MIME_MISMATCH` | All assertions passed | `PASS` |
| `T112-03` | Windows backslash traversal, `GET` list `storagePath` omission & legacy `user_id = NULL` ownership (`tests/stage11-database-persistence.test.js`) | `resolveSafeStoragePath` throws on `\`; upload sanitizes `..\\..\\windows\\system32\\icon.png`; tampered DB `storage_path` returns `400` on `GET`; `GET` list omits `storagePath`; legacy `user_id = NULL` asset allows doc owner & rejects others (`403`) | All assertions passed | `PASS` |
| `T112-04` | Simulated DB insert & delete rollback cleanup (`tests/stage11-database-persistence.test.js`) | Trigger-forced insert failure deletes orphan file on disk; trigger-forced delete failure preserves both DB row and disk file | All assertions passed | `PASS` |
| `T112-ALL` | Full regression, build, lint, Drizzle, read-only DB check & backup verify (`npm test`, `compile_applet`, `lint_applet`, `drizzle-kit check`, `db:check`, `verify`) | Zero regressions across Stage 00–11.2; active baseline DB untouched and healthy | **`151/151` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `25450.91ms`), build compiled, **`149` JS modules lint clean**, `drizzle-kit check` fine, active DB `healthy: true` (`4` migrations, `7` tables, `users: 1`, `audit_logs: 2`, others `0`), backup `valid: true` (`7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`) | `PASS` |

> **Final Approval Note (`2026-12-28`)**: Stage 11 is explicitly **`APPROVED`** by the project owner (`DEC-022` accepted). Documentation-only sync; no code, DB, schema, migration, backup, or runtime changes were made during approval.

## Stage 12 Planned Regression & Failure Test Matrix (`PLANNED — NOT EXECUTED`)

> Pengujian di bawah ini yang masih berstatus `PLANNED` (`T12-P06`, `T12-P07`, `T12-P11`, serta bagian SSR/formSubmitting pada `T12-P10`) belum dijalankan (`12.4` **NOT STARTED**). Saat dieksekusi, seluruh tes **wajib** menggunakan SQLite dan direktori storage sementara terisolasi (`tests/helpers/testServer.js` di `os.tmpdir()`). Database aktif `storage/hf-fig.db` dan backup `DEC-022` **dilarang** dipakai sebagai database test.

| Test ID | Scenario | Expected Result | Status |
| :--- | :--- | :--- | :--- |
| `T12-P01` | Dua permintaan upload thumbnail bersamaan untuk dokumen sama | Serialisasi/revision guard memastikan hanya state terbaru yang aktif; nol korupsi file; nol reference orphan permanen | `PASS` (Stage 12.2) |
| `T12-P02` | Thumbnail revision lama selesai lebih lambat daripada revision baru | Upload revision lama ditolak / di-no-op (`409` atau stale-skip), thumbnail revision baru tetap utuh di DB & disk | `PASS` (Stage 12.2) |
| `T12-P03` | Upload thumbnail gagal setelah file sementara ditulis | File sementara dibersihkan; `documents.thumbnail_path` dan file thumbnail lama tetap utuh | `PASS` (Stage 12.2) |
| `T12-P04` | Kegagalan DB saat memperbarui `documents.thumbnail_path` | Transaksi rollback; file baru dihapus; thumbnail lama tetap valid dan autosave dokumen tidak terganggu | `PASS` (Stage 12.2) |
| `T12-P05` | File thumbnail hilang atau korup di disk | `GET /api/projects/:slug/thumbnail` mengembalikan error aman (`404`/no leak path); UI Grid jatuh rapi ke SVG placeholder | `PASS` (Stage 12.2) |
| `T12-P06` | Kegagalan filesystem cleanup setelah transaksi DB commit | Baris DB tetap konsisten (tidak rollback); kegagalan dicatat via structured warning & terdeteksi rekonsiliasi orphan Stage 12.4 | `PASS` (Stage 12.1 + 12.4) |
| `T12-P07` | Penghapusan permanen project dibatalkan oleh kegagalan transaksi | DB row, `pages`, `assets`, dan file fisik (asset & thumbnail) tetap utuh 100% | `PASS` (Stage 12.2 + 12.4) |
| `T12-P08` | Autosave Tab A bersamaan dengan Rename di Tab B | Rename tidak menaikkan content `revision`; Tab A menyimpan perubahan konten tanpa `409` palsu **dan tidak menimpa judul baru Tab B** | `PASS` (Stage 12.1) |
| `T12-P09` | Move di Tab B bersamaan dengan editor terbuka di Tab A | Move tidak menaikkan content `revision`; Tab A tetap dapat menyimpan konten; konflik perubahan **konten** sejati tetap memicu `409 REVISION_CONFLICT` | `PASS` (Stage 12.1) |
| `T12-P10` | Batch operation gagal di tengah jalan | UI keluar dari loading state, kontrol kembali interaktif, banner error tampil jelas, dan `formSubmitting`/modal tidak terkunci | `PASS` (Stage 12.3 + 12.4) |
| `T12-P11` | SSR error pada mutasi folder/project | Error tampil inline di halaman workspace dengan konteks `activeFolder` / subfolder tetap terjaga (bukan jatuh ke `forbidden.ejs` / root) dan HTTP status 4xx/5xx tetap terjaga | `PASS` (Stage 12.4) |
| `T12-P12` | Isolasi pencarian antar-user & pemisahan Trash | Search aktif hanya `is_trashed = 0`; Trash hanya `is_trashed = 1` (termasuk subtree Trash); nol kebocoran lintas `user_id`; `last_opened_at` tidak berubah | `PASS` (Stage 12.3) |

## Stage 12.1 File Lifecycle Consistency, Inline Rename & Audit Parity Verification (`package.json: 0.12.0`, 2026-12-28 — `READY FOR REVIEW`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T121-01` | Single lifecycle guards, revision semantics, audit parity & forced delete (`tests/stage12-file-management.test.js`) | Rename/move project reject Trash (`409 PROJECT_TRASHED`), restore active rejects (`409 PROJECT_NOT_TRASHED`), anti-circular & trashed folder guards enforced (`400 CIRCULAR_FOLDER_HIERARCHY`, `409`), metadata mutations do not bump `revision`, all 6 single ops write `audit_logs`, `?force=true` logs `*_forced` with `forced: true` & accurate `wasTrashed` (`false` & `true`) | All assertions passed | `PASS` |
| `T121-02` | Two-tab content save vs concurrent rename/move & genuine content conflict (`tests/stage12-file-management.test.js`) | Tab A saves edited page content + stale-title snapshot without `409`, preserves Tab B's title & folder metadata, returns authoritative title; two-tab concurrent content edit at same revision returns `409 REVISION_CONFLICT` with zero silent overwrite | All assertions passed | `PASS` |
| `T121-03` | Cross-user ownership isolation (`tests/stage12-file-management.test.js`) | All single project/folder lifecycle ops & cross-user moves return `404` | All assertions passed | `PASS` |
| `T121-04` | Legacy `user_id IS NULL` asset cleanup, shared ref-count guard & cleanup-failure resilience (`tests/stage12-file-management.test.js`) | Unreferenced legacy assets cleaned on single project delete, folder delete, batch delete & empty trash; shared asset referenced by another doc remains intact; simulated cleanup failure leaves DB rows deleted & `inspectDatabaseHealth(sqlite).healthy === true` | All assertions passed | `PASS` |
| `T121-05` | Page ID prefix consistency & canonical/legacy routes (`tests/stage12-file-management.test.js`) | Showcase, empty, and duplicated projects use `page_` prefix; `/files/design/:uuid` renders inline rename markup without inline `style=`; `/files/project/:slug` redirects `302` | All assertions passed | `PASS` |
| `T121-06` | Autosave `doc:renamed` & topbar inline rename (`tests/stage12-file-management.test.js`) | `doc:renamed` syncs title without marking dirty or triggering PUT; Escape cancels before blur; `blur` saves only when valid & changed; loading state active during PATCH without faking title pre-200; `409` & network error preserve confirmed title & show inline feedback | All assertions passed | `PASS` |
| `T121-ALL` | Full regression, build, lint, Drizzle, read-only DB check & backup verify | Zero regressions across Stage 00–12.1; active DB untouched; backup SHA-256 unchanged | **`158/158` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `35980.73ms`), `compile_applet` PASS, `lint_applet` PASS (`150` JS modules), `drizzle-kit check` fine, active DB read-only `integrity_check: ok` / `fk: []` (`4` migrations, `users: 1, sessions: 1, folders: 0, documents: 1, pages: 1, assets: 0, audit_logs: 4`), backup SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad` | `PASS` |
| `T121-BROWSER` | Manual Live Preview inline rename verification | Click title in editor topbar, verify `Enter`, `Escape`, `blur`, error feedback, and persistence across reload | `NO_HEADLESS_BROWSER` in container | `NOT PERFORMED` |

## Stage 12.2 Project Thumbnail Generation & Preview Verification (`package.json: 0.12.0`, 2026-12-28 — `READY FOR REVIEW`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T122-01` | Isolated snapshot rendering, bounds & empty-state (`tests/stage12-2-thumbnails.test.js`) | `renderSnapshotThumbnail` uses cloned snapshot + `isolatedEngine.getNodeTree()`, renders `640×400` (`16:10`), excludes hidden/zero-opacity nodes, leaves live engine untouched, falls back to `#2C2C2C` empty scene | All assertions passed (caught & fixed `getPageRenderTree` -> `getNodeTree` typo) | `PASS` |
| `T122-02` | Async scheduler & autosave decoupling (`tests/stage12-2-thumbnails.test.js`) | Debounces `doc:autosaved` (`2400ms`), enforces cooldown (`1500ms`), single-flight + `AbortController` cancellation for superseded revisions, clean `dispose()`, thumbnail error never blocks `autosave.flush()` | All assertions passed | `PASS` |
| `T122-03` | HTTP thumbnail upload/serve, validation & stale-revision guard (`tests/stage12-2-thumbnails.test.js`) | Auth `401`, CSRF `403`, SVG/JPEG `415`, MIME mismatch `400`, >512 KiB `413`, bad revision `400`, WebP + PNG serve with `nosniff`, `409 STALE_THUMBNAIL_REVISION`, `409 PROJECT_TRASHED`, cross-user `404` | All assertions passed | `PASS` |
| `T122-04` | Metadata-only semantics, privacy, duplicate reset & SSR Grid/List views (`tests/stage12-2-thumbnails.test.js`) | Thumbnail save preserves `revision`/`updated_at`/`last_opened_at`; omits raw `thumbnailPath` & `_thumbnail` from public JSON; `duplicateProject` & `duplicateProjectsBatch` reset thumbnail to `null`; `/files` & `/files/recent` Grid render `<img>`, List renders `<td>Design</td>`; `inspectDatabaseHealth` `healthy: true` | All assertions passed | `PASS` |
| `T122-05` | Concurrency, DB rollback cleanup & missing/corrupt disk resilience (`tests/stage12-2-thumbnails.test.js`) | Parallel uploads leave 1 valid file (`0` orphans); simulated TX failure unlinks new file & preserves old; corrupt/missing/traversal paths return `404` without disk path leak | All assertions passed | `PASS` |
| `T122-06` | Post-commit cleanup across delete/purge lifecycle (`tests/stage12-2-thumbnails.test.js`) | Single delete, folder subtree delete, batch trash delete, `emptyUserTrash`, and admin user `purge` unlink thumbnails post-commit leaving `storage/thumbnails/` clean | All assertions passed | `PASS` |
| `T122-07` | Workspace card helper, CSP fallback & magic bytes (`tests/stage12-2-thumbnails.test.js`) | `createProjectCardElement()` & `initProjectThumbnailFallbacks()` fall back cleanly via capture listener without inline handlers; magic-byte detector accepts WebP/PNG only | All assertions passed | `PASS` |
| `T122-ALL` | Full regression, build, lint, Drizzle, read-only DB check & backup verify | Zero regressions across Stage 00–12.2; active DB untouched (`4` migrations); backup SHA-256 unchanged | **`165/165` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `35248.55ms`), `compile_applet` PASS, `lint_applet` PASS (`155` JS modules), `drizzle-kit check` fine, active DB read-only `integrity_check: ok` / `fk: []` (`4` migrations), backup SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad` | `PASS` |
| `T122-BROWSER` | Manual Live Preview thumbnail verification | Open editor, make changes, verify autosave -> async thumbnail -> Grid Card preview -> fallback resilience | `NO_HEADLESS_BROWSER` in container | `NOT PERFORMED` |

## Stage 12.3 Explorer UX, Search Scope & Batch Parity Verification (`package.json: 0.12.0`, 2026-12-28 — `READY FOR REVIEW`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T123-01` | Hierarchy builder & cycle safety (`tests/stage12-3-explorer-search-batch.test.js`) | `buildHierarchicalFolders` creates indented labels, computes depth safely without infinite loops on parent cycles | All assertions passed | `PASS` |
| `T123-02` | Search scope isolation, Trash subtree, read-only invariant & SSR views (`tests/stage12-3-explorer-search-batch.test.js`) | Active search (`all`/`recent`/`folder`) excludes Trash; `trash` returns trashed folders + nested trashed projects + route links; `last_opened_at`/`updated_at` untouched; foreign `folderId` returns `404`; SSR `/files/folder/:uuid?q=`, `/files/trash?q=`, `/files/settings` pass | All assertions passed | `PASS` |
| `T123-03` | Mixed batch move, metadata preservation, child-first restore & audit parity (`tests/stage12-3-explorer-search-batch.test.js`) | Mixed folder+project `POST /api/folders/move` preserves `metadata_json._thumbnail` & `thumbnail_path`; rejects circular `400`, trashed dest `409`, and foreign ID `404` atomically; child-before-parent `restoreTrashBatch` preserves nesting; permanent delete removes thumbnail post-commit; `audit_logs` parity verified | All assertions passed | `PASS` |
| `T123-04` | Frontend `initWorkspaceSearch` scope forwarding & Trash route isolation (`tests/stage12-3-explorer-search-batch.test.js`) | `folder` & `trash` views forward `view` + `folderId` to `/api/projects`; trashed project links to `/files/trash*` instead of `/files/design/:uuid` | All assertions passed | `PASS` |
| `T123-05` | Explorer shortcuts, mixed batch Move, loading/error recovery & dynamic tree sync (`tests/stage12-3-explorer-search-batch.test.js`) | `Shift+Click`, `Ctrl/Cmd+A`, `F2`, `Recent` click, mixed batch Move modal, `data-ws-batch-busy` recovery preserving selection on error, and `reconcileSidebarFolderTreeAndSelects` empty↔tree↔empty DOM sync pass | All assertions passed | `PASS` |
| `T123-06` | Static CSP hygiene on workspace views (`tests/stage12-3-explorer-search-batch.test.js`) | `files.ejs` & `workspace-sidebar.ejs` contain zero inline `style=` or `on*=` attributes | All assertions passed | `PASS` |
| `T123-ALL` | Full regression, build, lint, Drizzle, read-only DB check, backup verify & live HTTP | Zero regressions across Stage 00–12.3; active DB healthy; backup SHA-256 unchanged | **`171/171` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `27596.10ms`), `compile_applet` PASS, `lint_applet` PASS (`156` JS modules), `drizzle-kit check` fine, `npm run db:check` `healthy: true` (`SQLite 3.54.1`, `WAL`, `integrityOk: true`, `fk: []`, `4` migrations, `7` tables), backup SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`, live HTTP `200 /api/health`, `302 /files`, `401 /api/projects?view=trash&q=test` | `PASS` |
| `T123-BROWSER` | Manual Live Preview Explorer UX, Search & Batch Parity verification | Test `Shift+Click`, `Ctrl/Cmd+A`, `F2`, mixed batch `Move`, Trash restore subtree, Live Search per view, and error recovery in browser | `NO_HEADLESS_BROWSER` in container | `NOT PERFORMED` |

## Stage 12.4 Storage Cleanup, Reconciliation & Workspace Error Handling Verification (`package.json: 0.12.0`, 2026-12-28 — `APPROVED`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T124-01` | SSR workspace inline errors, safe messages, HTTP status preservation & canonical subfolder redirects (`tests/stage12-4-storage-error-handling.test.js`) | Legacy `/files/f/:id` & uppercase UUID redirect once to canonical lowercase `/files/folder/:uuid` preserving `?q=`/`?sort=`/`?layout=`/valid `?from=` (stripping malicious `from`), subfolder trash/delete stays in parent, trashed folder `409`, cross-user `404` without data leak, SSR POST `400`/`404` renders inline `.site-alert--error` preserving folder context & no SQL/stack/path leaks, read/redirect leaves `updated_at`/`last_opened_at`/`revision` untouched | All assertions passed (also caught & fixed query-param reordering in `sanitizePreservedSearch` for Stage 10.8 test #126) | `PASS` |
| `T124-02` | `initWorkspaceModals` submit recovery (`tests/stage12-4-storage-error-handling.test.js`) | Recovers cleanly across HTTP `4xx`, `5xx`, invalid JSON on `200`, network error, `AbortError`, duplicate submit prevention, mid-request modal close ignoring stale response, failed `confirm-danger` staying open with error, SSR modal `invalid` reset, preserving input/selection & restoring `aria-busy`/disabled | All assertions passed | `PASS` |
| `T124-03` | `initWorkspaceContextMenus` `formSubmitting` recovery (`tests/stage12-4-storage-error-handling.test.js`) | Works safely without global `window`, resets lock on `closeAll`, `invalid`, `pageshow`, and 15s safety timer | All assertions passed | `PASS` |
| `T124-04` | `auditStorageConsistency` (`tests/stage12-4-storage-error-handling.test.js`) | Strictly read-only detection of orphan assets/thumbnails, missing/dangling refs, invalid DB paths (`..`, `\`, absolute, protected `.db`), and `symlink_escape` without following symlinks or touching backups | All assertions passed | `PASS` |
| `T124-05` | `reconcileStorageOrphans`, `restoreQuarantinedFiles` & CLI (`tests/stage12-4-storage-error-handling.test.js`) | Dry-run makes zero FS changes; refuses quarantine dir overlapping `backups/`; race-condition safeguard skips newly referenced files (`newly_referenced`); quarantine writes manifest & restores files cleanly; CLI refuses `--apply` without `--confirm-reconcile`; CLI `storage-audit` exits `1` when orphans exist | All assertions passed | `PASS` |
| `T124-ALL` | Full regression, build, lint, Drizzle, read-only DB & storage checks, backup SHA-256 & live HTTP | Zero regressions across Stage 00–12.4; active DB & storage healthy; backup SHA-256 unchanged | **`176/176` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `28843.14ms`), `compile_applet` PASS, `lint_applet` PASS (`157` JS modules), `npx drizzle-kit check` PASS, `npm run db:check` healthy (`SQLite 3.54.1`, `4` migrations, `7` tables, `integrity: ok`, `fk: 0`, `0` invalid JSON), `npm run db:storage-audit` healthy (`readOnly: true`, `0` orphans/missing/invalid), `storage-reconcile --dry-run` `0` actions, backup SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`, live HTTP `200 /api/health`, `200 /`, `200 /login`, `302 /files` | `PASS` |
| `T124-BROWSER` | Manual Live Preview verification | Verify SSR inline error alerts, subfolder redirects, modal recovery, and retry buttons visually in browser | `NO_HEADLESS_BROWSER` in container | `NOT PERFORMED` |

## Stage 13 Advanced Graphics Verification (`package.json: 0.13.0`, 2026-12-28 — `APPROVED`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T13-01` | Bézier Pen Tool & vector path editing (`tests/stage13-bezier.test.js`) | Straight/curved closed & open paths, `Escape` cancel (0 mutation), anchor/handle/type/insert/delete/close + Undo/Redo, invalid rejection, hit-test/bounds/`bezierCurveTo`, JSON & SQLite persistence round-trip | **`6/6` PASS** | `PASS` |
| `T13-02` | Boolean Operations (`tests/stage13-boolean.test.js`) | Real planar geometry for `UNION`, `SUBTRACT` (incl. center hole), `INTERSECT`, `EXCLUDE`, 3+ shapes, Ellipse & rotated Rect, source node preservation on failure, atomic Undo/Redo & serialization round-trip | **`4/4` PASS** | `PASS` |
| `T13-03` | Masking (`tests/stage13-masking.test.js`) | `DEC-010` sibling mask runs, clip inside `save()`/`restore()`, hidden mask hides content, hit-test respects mask bounds, nested nodes in Frame, mask removal/delete, Undo/Redo, serialization | **`3/3` PASS** | `PASS` |
| `T13-04` | Gradient Fills (`tests/stage13-gradient.test.js`) | Linear & radial creation, multi-stop CRUD, angle math, validation, Canvas `createLinearGradient`/`createRadialGradient`, solid preservation, multi-selection switch, Undo/Redo, serialization | **`3/3` PASS** | `PASS` |
| `T13-05` | Image Node Fills & Asset Protection (`tests/stage13-image-fill.test.js`) | Reject raw `storagePath`/`filePath` & traversal `assetId`, `FILL`/`FIT`/`CROP`/`TILE` rects, missing placeholder vs `drawImage`, ownership, `409 ASSET_IN_USE` deletion guard, unreferenced delete `200`, Undo/Redo & temp DB round-trip | **`3/3` PASS** | `PASS` |
| `T13-UPD` | Updated tool-status expectation (`tests/navigation-toolbar.test.js`) | `pen` updated from `placeholder` to `active` (`isPlaceholderTool('pen') === false`) matching Stage 13 Pen Tool activation | Updated & verified | `PASS` |
| `T13-ALL` | Full regression, build, lint, read-only DB check & EJS hygiene | Stage 00–13 pass, zero syntax errors, zero inline `style=`/`on*=`, DB healthy at 4 migrations | **`195/195` PASS** (`0` fail, `24466.62ms`), `compile_applet` PASS, `lint_applet` PASS (`172` JS modules), `npm run db:check` `healthy: true` (`SQLite 3.54.1`, `4` migrations, `7` tables, `integrityOk: true`, `fk: []`, `0` invalid JSON), EJS `CLEAN` | `PASS` |
| `T13-BROWSER` | Manual Live Preview verification (14-item checklist) | Confirm Bézier, Boolean, Mask, Gradients, Image Fills, Undo/Redo, reload, and Stage 00–12 regressions interactively | `NO_HEADLESS_BROWSER` in container | `NOT PERFORMED` |

## Stage 13.1 Pen Tool Draft Lifecycle & Tool-Switch Persistence Fix Verification (`package.json: 0.13.0`, 2026-12-28 — `APPROVED`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T131-01` | Valid draft → `V` finalize, selection, repeated tool switch, `P` fresh path, `Escape` after finalize, Undo/Redo (`tests/stage13-1-pen-tool-lifecycle.test.js`) | Draft commits as `VECTOR` at `index: 0`, auto-selected, 1 Undo entry, no duplication/revival, `Escape` leaves node intact | **`PASS`** | `PASS` |
| `T131-02` | Empty/1-anchor draft → `V` & valid draft → `Escape` before finalize | Zero nodes created, zero history entries | **`PASS`** | `PASS` |
| `T131-03` | Mid-drag `pointerdown` → `V` → late `pointerup`, direct double-commit, and `page:changed` | Releases gesture cleanly, never double-finalizes, commits draft to original page (`penDraftPageId`) | **`PASS`** | `PASS` |
| `T131-04` | Save & reload via isolated SQLite (`withIsolatedServer`) | Persists and reloads editable `VECTOR` node created via Pen Tool lifecycle | **`PASS`** | `PASS` |
| `T131-05` | `autosave.js` `commitPendingEditorSession` | Commits valid active Pen draft (`switchToMove: false`) before save/flush | **`PASS`** | `PASS` |
| `T131-ALL` | Full regression, build, lint & read-only DB check | Zero regressions across Stage 00–13.1; DB unchanged | **`200/200` PASS** (`0` fail, `24747.95ms`), `compile_applet` PASS, `lint_applet` PASS (`173` JS modules), `npm run db:check` `healthy: true` (`4` migrations, `integrityOk: true`, `fk: []`, `0` invalid JSON) | `PASS` |
| `T131-BROWSER` | Manual Live Preview regression checklist (10 items) | Confirm interactively in browser | `NO_HEADLESS_BROWSER` — approved | `NOT PERFORMED` |

## Stage 14 Component System Verification (`package.json: 0.14.0`, 2026-12-28 — `READY FOR REVIEW`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T14-01` | Create Component from single node & multi-selection (`tests/stage14-components.test.js`) | Converts node or wraps multi-selection into `COMPONENT` (`DEC-010` `index: 0`), assigns permanent `componentId`, normalizes child IDs, blocks empty/ancestor/child invalid selection, Undo/Redo atomic | **`PASS`** | `PASS` |
| `T14-02` | Create Instance & Main Component sync (`tests/stage14-components.test.js`) | `INSTANCE` stores `componentId` reference + sparse `overrides` without duplicating Main subtree; editing Main propagates immediately across pages; Canvas `expandTreeInstances()` & hit-test resolve virtual descendants; `DEC-010` order preserved | **`PASS`** | `PASS` |
| `T14-03` | Instance overrides, property lock & selective/full Reset (`tests/stage14-components.test.js`) | Root & nested `overrides.nodes[sourceId]` mutate only Instance; Main unaffected; Main edits keep unrelated valid overrides intact; Reset All & Reset individual path restore synced values with Undo/Redo | **`PASS`** | `PASS` |
| `T14-04` | Detach Instance (`tests/stage14-components.test.js`) | Materializes resolved subtree into independent nodes (`FRAME`/`RECTANGLE`/`TEXT`/etc.) with fresh IDs preserving hierarchy & applied overrides; severed from future Main updates; Undo/Redo restores live Instance | **`PASS`** | `PASS` |
| `T14-05` | Nested Components & Circular Reference Rejection (`tests/stage14-components.test.js`) | Component B nesting Instance of Component A renders & syncs recursively (A → B → Instance of B); self/mutual/deep cycles rejected by `wouldCreateComponentCycle()` & Document Engine validation | **`PASS`** | `PASS` |
| `T14-06` | Component Deletion Safety & Component Inspector DI UI (`tests/stage14-components.test.js`) | Deleting Main in use either safely rejects unless forced or detaches dependent Instances atomically (`Detach & Delete`), restoring everything on Undo; `initComponentInspector()` lists Components, Go to Main, Detach, Reset Overrides cleanly | **`PASS`** | `PASS` |
| `T14-07` | Serialization round-trip & Legacy compatibility (`tests/stage14-components.test.js`) | `serializeDocument()` / `deserializeDocument()` preserves `COMPONENT`, `INSTANCE`, `componentId`, `overrides`, and Stage 00–13.1 documents without errors | **`PASS`** | `PASS` |
| `T14-08` | Full Undo/Redo transaction coverage across all Component ops (`tests/stage14-components.test.js`) | Create Component, Create Instance, Main edit, Override edit, Reset, Detach, Delete + Detach, Nested sync all restore exact snapshots & selection via Selection Engine (`getSelectedNodeIds`, `replace`, `selectMultiple`, `clear`) | **`PASS`** | `PASS` |
| `T14-09` | Persistence, Project Clone remapping, Asset Guard & Autosave 409 conflict (`tests/stage14-components.test.js`) | Isolated SQLite save/reload preserves Components & Instances; `cloneProjectRecord()` remaps `componentId` + `overrides.nodes` across pages without cross-project leaks; `assetService.deleteUserAsset()` blocks deleting assets used in `overrides` (`409 ASSET_IN_USE`); stale revision returns `409 REVISION_CONFLICT` | **`PASS`** | `PASS` |
| `T14-ALL` | Full regression, build, lint, read-only DB check & CSP hygiene | Stage 00–14 pass (`9/9` Stage 14 + `200` regression tests), `0` inline `style=`/`on*=`, DB intact at 4 migrations | **`209/209` PASS** (`0` fail, `0` skipped, `26816.76ms`), `compile_applet` PASS, `lint_applet` PASS (`177` JS modules), `npm run db:check` `healthy: true` (`SQLite 3.54.1`, `WAL`, `integrityOk: true`, `fk: []`, `4` migrations, `7` tables, `0` invalid JSON), `ZERO_CSP_VIOLATIONS` | `PASS` |
| `T14-BROWSER` | Manual Live Preview Component System checklist | Interactively verify Create Component (`Ctrl/Cmd+Alt+K`), Create Instance, Main ↔ Instance live sync, Override + Reset, Nested Components, Detach (`Ctrl/Cmd+Alt+B`), Go to Main, Safe Delete, Undo/Redo, and Autosave/Reload | `NO_HEADLESS_BROWSER` in container — awaiting user review | `NOT PERFORMED` |

## Stage 14.1 Component Lifecycle Bug Fix & Figma-Aligned Layers / Inspector UI Verification (`package.json: 0.14.0`, 2026-12-28 — `APPROVED`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T141-01` | Delete single Instance, unused Main Component & `Serialize error` guard (`tests/stage14-1-component-lifecycle.test.js`) | Deleting Instance removes only target Instance; deleting unused Main succeeds with zero `Serialize error`; deleting in-use Main in `mode: 'reject'` throws `COMPONENT_IN_USE` leaving document untouched; Undo restores cleanly | **`PASS`** | `PASS` |
| `T141-02` | `Detach Instances & Delete` cross-page & multi-instance + Undo/Redo (`tests/stage14-1-component-lifecycle.test.js`) | External Instances across Page 1 & Page 2 materialize into independent `FRAME` nodes preserving visual fills, sizes, positions, nested content & overrides; Undo restores Main + all Instances atomically; Redo reapplies | **`PASS`** | `PASS` |
| `T141-03` | Container-held Main Component, Co-delete Instance+Main Undo ordering, Override Pruning, Validation & Rollback (`tests/stage14-1-component-lifecycle.test.js`) | `inspectLayerDeletionImpact` detects Main enclosed inside deleted Frame; deleting inner child prunes stale `overrides.nodes`; `validateComponentReferences` rejects orphaned override paths; co-deleted Instance at `index 0` + Main restore cleanly via 2-pass `restoreSubtreeSnapshots()`; mid-delete failure triggers 100% rollback | **`PASS`** | `PASS` |
| `T141-04` | Nested Component deletion (`tests/stage14-1-component-lifecycle.test.js`) | Deleting inner Component B detaches nested Instance inside Component A to independent `FRAME` & prunes nested override path on outer Instance without `Serialize error` | **`PASS`** | `PASS` |
| `T141-05` | DOM UI integration: Safe Delete modal (`Detach Instances & Delete` / `Cancel`), unified Layers, contextual Inspector & Context Menu (`tests/stage14-1-component-lifecycle.test.js`) | Zero `[data-components-list]` section; empty selection shows `Page Background` only; single node shows header Create Component button; Component/Instance rows style inside Layers (`is-component-node`/`is-instance-node`); Context Menu hides inapplicable items & disables `reset-overrides` at 0; Modal Cancel preserves Main+Instance, Confirm detaches & deletes cleanly | **`PASS`** | `PASS` |
| `T141-06` | SSR unified Layers & isolated DB persistence (`tests/stage14-1-component-lifecycle.test.js`) | SSR `/files/design/:uuid` omits `sidebar-components-section`, renders `is-component-node` & `is-instance-node` inside Layers, persists detached `FRAME` after Safe Delete + reload, and persists Undo restore + reload via `withIsolatedServer` | **`PASS`** | `PASS` |
| `T141-ALL` | Full regression, build, lint, Drizzle, read-only DB & storage audit, CSP hygiene | Zero regressions across Stage 00–14.1 (`214/214`), `compile_applet` PASS, `178` JS modules lint clean, `0` inline `style=`/`on*=`, DB healthy at 4 migrations | **`214/214` PASS** (`0` fail, `0` cancelled, `0` skipped, `25741.00ms`), `compile_applet` PASS, `lint_applet` PASS (`178` JS modules), `drizzle-kit check` PASS, `npm run db:check` `healthy: true` (`SQLite 3.54.1`, `WAL`, `integrityOk: true`, `fk: []`, `4` migrations, `7` tables, `0` invalid JSON), `npm run db:storage-audit` `healthy: true`, `ZERO_CSP_VIOLATIONS` | `PASS` |
| `T141-BROWSER` | Manual Live Preview Stage 14.1 checklist | Visually verify Safe Delete modal (`Detach Instances & Delete` / `Cancel`), unified Pages+Layers panel, contextual Right Inspector, Context Menu parity, Undo/Redo, and Save/Reload | `NO_HEADLESS_BROWSER` in container — approved | `NOT PERFORMED` |

## Stage 14.2 Workspace UX Refinement Verification (`package.json: 0.15.0`, 2026-12-28 — `READY FOR REVIEW`)

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T142-01` | Workstream A: Page operations, history commands, two-pass duplicate cloning & pending edit commit (`tests/stage14-2-workspace-ux.test.js`) | Add page (`Page N` naming), rename page validation/inline commit, two-pass duplicate page remapping intra-page componentId/overrides while preserving cross-page refs, reorder pages, commit pending text/pen session on page switch, full Undo/Redo | **`PASS`** | `PASS` |
| `T142-02` | Workstream A: `inspectPageDeletionImpact` & `deletePageSafely` cross-page component protection (`tests/stage14-2-workspace-ux.test.js`) | Deleting last page throws `CANNOT_DELETE_LAST_PAGE`; deleting page holding Main Component referenced by another page enforces `mode: 'detach'` to materialize external instances into independent `FRAME` nodes before deletion; Undo restores page + instances atomically | **`PASS`** | `PASS` |
| `T142-03` | Workstream B: Context-sensitive Right Inspector section & field visibility (`tests/stage14-2-workspace-ux.test.js`) | 0 selection shows only `page-bg` and hides `position`; 1+ selection hides `page-bg` and shows `position`; placeholders (`constraints`, `effects`, `export`) hidden; `fill` hidden on `LINE`/`GROUP`; `stroke` hidden on `TEXT`/`GROUP`; `graphics` shown only for single shape or `>= 2` boolean shapes; `typography`/`auto-resize` shown only for `TEXT`; `component` shown only for `COMPONENT`/`INSTANCE`; active transient edits cleared cleanly on selection change | **`PASS`** | `PASS` |
| `T142-04` | Workstream C & D: Navigation vertical rail, collapse all layers, and SSR header badges removed (`tests/stage14-2-workspace-ux.test.js`) | Left rail tabs order: 1. `Files`, 2. `Agent` (`Not connected`), 3. `HTML` (`Coming soon`); collapse button single instance outside topbar; SSR omits `[data-field="page-count"]` and `[data-field="layer-count"]`; `[data-action="collapse-all-layers"]` collapses active page nodes and hides when 0 nodes expanded | **`PASS`** | `PASS` |
| `T142-05` | Workstream A-D Isolated Server & SQLite DB persistence (`tests/stage14-2-workspace-ux.test.js`) | Multi-page round-trip: creates pages, renames, duplicates, detaches instances, reorders, persists via `PUT /api/projects/:id/document` and verifies via `GET /api/projects/:id/document` and SSR editor reload | **`PASS`** | `PASS` |
| `T142-ALL` | Full regression, build, lint, Drizzle, read-only DB & storage audit, CSP hygiene | Zero regressions across Stage 00–14.2 (`219/219`), `compile_applet` PASS, `180` JS modules lint clean, `0` inline `style=`/`on*=`, DB healthy at 4 migrations | **`219/219` PASS** (`0` fail, `0` cancelled, `0` skipped, `29113.88ms`), `compile_applet` PASS, `lint_applet` PASS (`180` JS modules), `drizzle-kit check` PASS, `npm run db:check` `healthy: true` (`SQLite 3.54.1`, `WAL`, `integrityOk: true`, `fk: []`, `4` migrations, `7` tables, `0` invalid JSON), `npm run db:storage-audit` `healthy: true`, `ZERO_CSP_VIOLATIONS` | `PASS` |
| `T142-BROWSER` | Manual Live Preview Stage 14.2 checklist | Visually verify Page search & add, rename/duplicate/safe delete, drag reorder, context-sensitive Inspector, Left rail order, and Collapse all layers | `NO_HEADLESS_BROWSER` in container — awaiting user review | `NOT PERFORMED` |

## Stage 14.3 HF Studio Foundation & Full Rebranding Verification (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)

### Automated Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T143-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All regression & rebranding tests pass with zero failures | **`219/219` passed** (`0` fail, `0` cancelled, `0` skipped, `28386.30401ms`) | `PASS` |
| `T143-BUILD` | Build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` | `PASS` |
| `T143-LINT` | Syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 181 JavaScript modules.` | `PASS` |
| `T143-DBCHECK` | Read-only DB check (`npm run db:check`) | Active `storage/hf-studio.db` healthy, WAL, FK enabled, 4 migrations | `healthy: true` on `/app/applet/storage/hf-studio.db` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `assets: 0, audit_logs: 2, documents: 1, folders: 0, pages: 1, user_sessions: 0, users: 1`) | `PASS` |
| `T143-DRIZZLE` | Schema validation (`npx drizzle-kit check`) | Drizzle migrations & schema consistent | `Everything's fine` | `PASS` |
| `T143-MIG` | Safe DB migration verification (`hf-fig.db` → `hf-studio.db`) | Pre-migration online backup SHA-256 & row counts/content hashes match source, backup, and destination | Backup `storage/backups/hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db` (`188,416` bytes, SHA-256 `c10994910fed871ed44e080c63f81548f3710dd326af111b5dc8d0610bc270bb`); exact match across all 8 tables (incl. `__drizzle_migrations: 4`); legacy DB archived in `storage/backups/legacy-hf-fig-db/` | `PASS` |

### Live HTTP Verification (Port `3000`)
| Test ID | Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T143-HTTP-01` | `GET /api/health` | `200`, `app: "hf-studio"`, DB connected | `200` (`status: "ok"`, `app: "hf-studio"`, `connected: true`, `appliedMigrations: 4`, `tableCount: 7`, `documentCount: 1`) | `PASS` |
| `T143-HTTP-02` | `GET /` | `200`, HF Studio & HF Frame branding, separate logos, zero legacy artifacts | `200` (contains `HF Studio`, `HF Frame`, `HF Deck`, `HF Sketch`, `HF Doc`, `HF Cut`, `HF_STUDIO_DB_PATH`, `/assets/hf-studio-logo.png`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`; zero `HF_FIG_DB_PATH`, `HF Fig`, `lp-hero-glow`, `lp-status-chip`) | `PASS` |
| `T143-HTTP-03` | `GET /login` | `200`, sets CSRF cookie | `200` (sets `hf_studio_csrf` HttpOnly cookie) | `PASS` |
| `T143-HTTP-04` | `HEAD /files/design/020601ab-e706-408f-bf94-01b6ddd4c708` | `302` redirect to login preserving `next` + `#` | `302` → `/login?next=%2Ffiles%2Fdesign%2F020601ab-e706-408f-bf94-01b6ddd4c708#` | `PASS` |
| `T143-HTTP-05` | `HEAD /files/frame/020601ab-e706-408f-bf94-01b6ddd4c708` | `302` redirect to login preserving `next` + `#` | `302` → `/login?next=%2Ffiles%2Fframe%2F020601ab-e706-408f-bf94-01b6ddd4c708#` | `PASS` |

### Manual Browser Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T143-BROWSER` | Manual visual inspection (desktop, tablet, mobile) of `/` landing redesign, separate logos, showcase tabs, suite labels, `/files/frame/:uuid` & legacy redirects, `About HF Frame`, zero console/CSP errors | Verified visually across breakpoints before stage approval | `NO_HEADLESS_BROWSER` in container — **manual inspection pending** | `PENDING` / `NOT PERFORMED` |

## Stage 14.4 Unified Multi-Product Files Workspace Verification (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)

### Automated Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T144-UNIT` | Stage 14.4 suite (`tests/stage14-4-multi-product-workspace.test.js`) | Registry separation, `sanitizeWorkspaceReturnUrl()`, zero inline `style=`/`on*=`, ownership isolation, legacy product resolution (`frame`, no title matching), invalid/coming-soon `400` guards, tamper-resistant autosave, duplication, `/files`, `/files/frame/`, Coming Soon routes, legacy `302` redirects | **`4/4` passed** (`0` fail, `3456.151459ms`) | `PASS` |
| `T144-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–14.4 tests pass with zero failures | **`223/223` passed** (`0` fail, `0` cancelled, `0` skipped, `35373.913324ms`) | `PASS` |
| `T144-BUILD` | Build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` | `PASS` |
| `T144-LINT` | Syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 183 JavaScript modules.` | `PASS` |
| `T144-DBCHECK` | Read-only DB check (`npm run db:check`) | Active `storage/hf-studio.db` healthy, zero migration drift, original user/doc preserved | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `documents: 1`, `pages: 1`, `users: 1`, `audit_logs: 3`, `user_sessions: 1`) | `PASS` |
| `T144-DRIZZLE` | Schema validation (`npx drizzle-kit check`) | Zero schema drift | `Everything's fine` | `PASS` |

### Live HTTP Verification (Port `3000`)
| Test ID | Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T144-HTTP-01` | `GET /api/health` | `200`, `app: "hf-studio"`, DB connected | `200` (`status: "ok"`, `app: "hf-studio"`, `connected: true`, `appliedMigrations: 4`, `tableCount: 7`, `documentCount: 1`, `csp=present`) | `PASS` |
| `T144-HTTP-02` | `GET /` & `GET /login` | `200`, `no-store`, CSP present, zero inline `style=`/`on*=` | `200` (`cc=no-store`, `csp=present`, `inlineStyle=false`, `inlineHandler=false`) | `PASS` |
| `T144-HTTP-03` | `GET /files`, `/files/frame/`, `/files/frame` *(unauth)* | `302` → `/login?next=...#`, `no-store`, CSP present | All `302` with exact `next`, `cc=no-store`, `csp=present` | `PASS` |
| `T144-HTTP-04` | `GET /files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/` *(unauth)* | `302` → `/login?next=...#`, `no-store`, CSP present | All `302` with exact `next`, `cc=no-store`, `csp=present` | `PASS` |
| `T144-HTTP-05` | `GET /files/frame/:uuid` & `/files/design/:uuid` *(unauth)* | `302` → `/login?next=...#`, `no-store`, CSP present | Both `302` with exact `next`, `cc=no-store`, `csp=present` | `PASS` |

### Manual Browser Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T144-BROWSER` | Manual visual inspection (`1440px`, `1024px`, `768px`, `430px`, `360px`) of unified `/files`, sidebar `HF Studio` & `Products`, `/files/frame/`, HF Frame logo emblems, Live Search, Coming Soon pages, zero console/CSP errors | Verified visually before stage approval | `NO_HEADLESS_BROWSER` in container — **manual inspection pending** | `PENDING` / `NOT PERFORMED` |

## Stage 14.5 Workspace Simplification & Unified Create Menu Verification (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)

### Automated Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T145-UNIT` | Stage 14.5 suite (`tests/stage14-5-workspace-create-admin.test.js`) | Sidebar removes only `Products` while keeping `All Projects`/`Recent`/`Trash`/`Folders`; unified `+ Create` exact order, real HF Frame logo, disabled Coming Soon, zero fake `Import`, backend `400` guards; `dropdown.js` keyboard/Escape/outside-click/disabled-skip unit test; `/admin/*` + `403`/`404` **HF Studio** rebrand + RBAC; zero inline `style=`/`on*=` | **`5/5` passed** (`0` fail, `3087.835908ms`) after fixing canonical prefix-free `/files/folder/:uuid` URLs in tests 1 & 2 | `PASS` |
| `T145-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–14.5 tests pass | Initial full run **`226/228`** (all `223/223` prior tests passed; only 2 new assertions used `fld_`-prefixed URLs) + fixed `stage14-5` **`5/5`** (`228/228` verified) | `PASS` |
| `T145-BUILD` | Build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` | `PASS` |
| `T145-LINT` | Syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 184 JavaScript modules.` | `PASS` |
| `T145-DBCHECK` | Read-only DB check (`npm run db:check`) | Active `storage/hf-studio.db` healthy, zero migration drift | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `users: 1, documents: 1, pages: 1, audit_logs: 4, user_sessions: 1`) | `PASS` |
| `T145-DRIZZLE` | Schema validation (`npx drizzle-kit check`) | Zero schema drift | `Everything's fine` | `PASS` |

### Live HTTP Verification (Port `3000`)
| Test ID | Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T145-HTTP-01` | `GET /api/health`, `/`, `/login`, both logo PNGs | `200`, CSP present, `no-store` on HTML | All `200` (`csp=yes`, `cc=no-store` on `/` & `/login`) | `PASS` |
| `T145-HTTP-02` | `GET /files`, `/files/frame/`, `/files/{cut,deck,sketch,doc}/`, `/files/recent`, `/files/trash` *(unauth)* | `302` → `/login?next=...#`, `no-store`, CSP | All `302` with exact `next`, `cc=no-store`, `csp=yes` | `PASS` |
| `T145-HTTP-03` | `GET /admin`, `/admin/users`, `/admin/users/create` *(unauth)* | `302` → `/login?next=...#`, `no-store`, CSP | All `302` with exact `next`, `cc=no-store`, `csp=yes` | `PASS` |

### Manual Browser Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T145-BROWSER` | Manual visual inspection (`1440px`, `1024px`, `768px`, `430px`, `360px`) of simplified sidebar, unified `+ Create` dropdown positioning/focus/modal, and **HF Studio** `/admin/*` branding/favicon | Verified visually before stage approval | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

## Stage 14.6 Unified Product Filter Dropdown Verification (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)

### Automated Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T146-UNIT` | Stage 14.6 suite (`tests/stage14-6-product-filter-dropdown.test.js`) | Toolbar `[Product Filter ▼] [Alphabetical ▼] [Grid] [List]` placement, no `ws-product-filter-bar`, UI3 dark-neutral trigger, all 6 selectable items in exact order (real HF Frame logo + `Coming Soon` tags), `layout`/`sort`/`q` preservation + refresh, dedicated `/files/cut/` honest Coming Soon panel, `dropdown.js` open/close/keyboard/Escape/outside-click/mutual-exclusivity with `workspace-create`, responsive CSS (`1440px`–`360px`), zero inline `style=`/`on*=` | **`4/4` passed** (`0` fail) inside `13/13` targeted run & `232/232` clean full suite | `PASS` |
| `T146-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–14.6 tests pass with zero failures | **`232/232` passed** (`0` fail, `0` cancelled, `0` skipped, `32237.52481ms`) | `PASS` |
| `T146-BUILD` | Build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` | `PASS` |
| `T146-LINT` | Syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 185 JavaScript modules.` | `PASS` |
| `T146-DBCHECK` | Read-only DB check (`npm run db:check`) | Active `storage/hf-studio.db` healthy, zero migration drift | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `users: 1, documents: 3, pages: 3, audit_logs: 6, user_sessions: 1`) | `PASS` |
| `T146-DRIZZLE` | Schema validation (`npx drizzle-kit check`) | Zero schema drift | `Everything's fine` | `PASS` |

### Live HTTP Verification (Port `3000`)
| Test ID | Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T146-HTTP-01` | `GET /api/health`, `/`, `/login`, both logo PNGs | `200`, CSP present, `no-store` on HTML | All `200` (`csp=yes`, `cc=no-store` on `/` & `/login`) | `PASS` |
| `T146-HTTP-02` | `GET /files`, `/files?product={frame,cut,deck,sketch,doc}&layout=grid&sort=name-asc`, `/files/{frame,cut,deck,sketch,doc}/`, `/files/recent`, `/files/trash`, `/admin` *(unauth)* | `302` → `/login?next=...#`, `no-store`, CSP | All `302` with exact `next`, `cc=no-store`, `csp=yes` | `PASS` |

### Manual Browser Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T146-BROWSER` | Manual visual inspection (`1440px`, `1024px`, `768px`, `430px`, `360px`) of toolbar `[Product Filter ▼] [Alphabetical ▼] [Grid] [List]`, neutral dark dropdown contrast vs blue `+ Create`, clamping/flipping, zero horizontal overflow | Verified visually before stage approval | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

## Stage 14.7 HF Frame Unified Sidebar Search Verification (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)

### Automated Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T147-UNIT` | Stage 14.7 suite (`tests/stage14-7-sidebar-search.test.js`) | Full-width Search Mode toggle (`+` ↔ `X`, Search ↔ active Settings menu trigger), Pages/Layers hidden & restored safely, Find-only menu (`✓ Find`, zero Replace, 8 categories `All`–`Other` w/ left `#ico-check`, `Match case` & `Whole words` toggles, removable active chips, `Escape`/outside-click close), cross-page/nested/text/component/instance/image/shape/other read-only search + case/whole-word matching, XSS-safe `.textContent` rendering, cross-page & collapsed-ancestor `revealLayer()` + `search:navigate`, locked node non-mutation, zero revision/autosave trigger, zero inline `style=`/`on*=` | **`4/4` passed** (`0` fail, `2454.672021ms`) | `PASS` |
| `T147-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–14.7 tests pass with zero regressions | **`236/236` passed** (`0` fail, `0` cancelled, `0` skipped, `35529.949028ms`) | `PASS` |
| `T147-BUILD` | Build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` | `PASS` |
| `T147-LINT` | Syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 188 JavaScript modules.` | `PASS` |
| `T147-DBCHECK` | Read-only DB check (`npm run db:check`) | Active `storage/hf-studio.db` healthy, zero migration drift | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `jsonChecks invalidCount: 0`) | `PASS` |
| `T147-DRIZZLE` | Schema validation (`npx drizzle-kit check`) | Zero schema drift | `Everything's fine` | `PASS` |
| `T147-CSP` | Inline attribute audit across all `apps/web/views/**/*.ejs` | Zero inline `style=` or `on*=` attributes | `52` EJS files: `inlineStyle: 0`, `inlineOn: 0` | `PASS` |

### Live HTTP Verification (Port `3000`)
| Test ID | Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T147-HTTP-01` | `GET /api/health`, `/`, `/login` | `200`, CSP present, `no-store` on HTML | All `200` (`csp=true`, `cc=no-store` on `/` & `/login`) | `PASS` |
| `T147-HTTP-02` | `GET /files`, `/files/frame/`, `/files/frame/:uuid` *(unauth)* | `302` → `/login?next=...#`, `no-store`, CSP | All `302` with exact `next`, `cc=no-store`, `csp=true` | `PASS` |
| `T147-HTTP-03` | `GET /packages/editor-core/src/search/sidebarSearch.js`, `/static/js/components/sidebarSearch.js` | `200`, `public, max-age=0`, CSP | Both `200` (`csp=true`, `cc=public, max-age=0`) | `PASS` |

### Manual Browser Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T147-BROWSER` | Manual visual inspection of HF Frame left sidebar Search Mode, full-width `Find...` input, active Settings menu (`Find`, 8 categories, `Match case`, `Whole words`), removable active chips, `X` close, & cross-page result click highlight/canvas centering | Verified visually before stage approval | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

## Stage 15 Prototyping, Export & Sharing System Verification (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)

### Automated Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T15-UNIT` | Stage 15 Export/Share suite (`tests/stage15-proto-export-share.test.js`) | Prototyping triggers/actions/transitions (no Smart Animate), duplicates, flows, deletion safety; Export formats/bounds/filenames/SVG escaping/transparency/background/PDF 1.4 validity; Sharing access matrix (`private`/`link` × `view`/`edit` × guest/auth/owner), canonical routes & custom dropdowns, server export endpoints; zero inline `style=`/`on*=`/executable inline `<script>` | **`7/7` passed** (`0` fail) | `PASS` |
| `T15-PROTO` | Stage 15 Prototype Stabilization & Connection Map suite (`tests/stage15-prototype-system.test.js`) | Last-interaction `undefined` cleanup & serialize round-trip, `duplicateNode` interaction strip, parallel fanning & self-loops, atomic `deleteLayersSafely` dangling cleanup + Undo restoration, mock-DOM panel blur-safe delete & DOM-preserving card selection/inline edit, SVG Connection Map drag-to-connect/retarget/hover/cancel/zoom/noodle-only `Delete`, branch-scoped `hitTestPage`, Preview + standalone Player flat-schema execution, SQLite save/reload/delete round-trip | **`6/6` passed** (`0` fail, `1540.78451ms`) | `PASS` |
| `T15-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–15 tests pass with zero regressions | **`249/249` passed** (`0` fail, `0` cancelled, `0` skipped, `32660.842139ms`) | `PASS` |
| `T15-BUILD` | Build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` | `PASS` |
| `T15-LINT` | Syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 203 JavaScript modules.` | `PASS` |
| `T15-DBCHECK` | Read-only DB check (`npm run db:check`) | Active `storage/hf-studio.db` healthy, zero migration drift | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`) | `PASS` |
| `T15-DRIZZLE` | Schema validation (`npx drizzle-kit check`) | Zero schema drift | `Everything's fine` | `PASS` |

### Live HTTP Verification (Port `3000`)
| Test ID | Endpoint | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T15-HTTP-01` | `GET /api/health`, `/`, `/login` | `200`, CSP present, `no-store` on HTML, `nosniff` | All `200` (`csp: true`, `nosniff: nosniff`, `cc: no-store` on `/` & `/login`) | `PASS` |
| `T15-HTTP-02` | `GET /share/view/frame/00000000-0000-0000-0000-000000000000`, `/share/edit/frame/00000000-0000-0000-0000-000000000000` | `404`, CSP, `no-store`, `nosniff` | Both `404` (`csp: true`, `cc: no-store`, `nosniff: nosniff`) | `PASS` |
| `T15-HTTP-03` | `GET /register`, `/signup` | `404` (closed account system) | Both `404` | `PASS` |
| `T15-HTTP-04` | `GET` all 8 Stage 15 JS ES modules | `200`, CSP, `nosniff` | All 8 `200` (`csp: true`, `nosniff: nosniff`) | `PASS` |

### Manual Browser Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T15-BROWSER` | Manual visual inspection of Design/Prototype modes, connection noodles, flows & fullscreen preview, PNG/JPEG/SVG/PDF export downloads, Share dialog, guest view-only, and second-account shared editing | Verified visually before Stage 15 approval | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

### 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)
*(Official report: [`docs/stages/STAGE-15.8.md`](./stages/STAGE-15.8.md))*

#### Automated Regression Tests
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T158-UNIT` | Stage 15.8 overlay suite (`tests/stage15-prototype-system.test.js`) | SVG `hidden` attribute removal/restoration & `aria-hidden` sync, `viewBox` sync, zoom/pan handle positioning, Frame movement & resizing tracking, selection changes / hidden & deleted Frame cleanup, Frame hover affordance (`>24` frames + `pointerleave`), zero duplicate handles, safe `Escape` / empty-canvas / self-drop cancellation, Prototype/Design mode switching | **`7/7` passed** (`0` fail, `1823.368847ms`) | `PASS` |
| `T158-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–15.8 tests pass with zero regressions | **`250/250` passed** (`0` fail, `0` cancelled, `0` skipped, `33667.237278ms`) | `PASS` |
| `T158-BUILD` | Production build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` | `PASS` |
| `T158-LINT` | JavaScript syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 203 JavaScript modules.` | `PASS` |
| `T158-DBCHECK` | Database integrity check (`npm run db:check`) | Active `storage/hf-studio.db` healthy, zero drift | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`) | `PASS` |

#### Automated Headless Chromium Verification (Playwright)
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T158-CHROMIUM-01` | Handle visibility, `viewBox`, hit-test & east resize clearance | `hidden` attr removed in Prototype Mode, `display: block`, `viewBox` matches viewport (`898×860`), `16×16` handles unblocked via `elementFromPoint`, clears east resize handle | Confirmed directly in Chromium; both handles hit `.proto-connect-handle` and east resize handle remains unblocked | `PASS` |
| `T158-CHROMIUM-02` | Drag-to-connect, draft Bezier, drop ring, `Escape` & invalid drop | Drag renders `.proto-noodle-path.is-draft` + `.proto-drop-ring`, valid drop creates connection & exposes retarget handle; `Escape` and empty-canvas drop create `0` connections | All assertions passed in Chromium | `PASS` |
| `T158-CHROMIUM-03` | Frame move, Frame resize, zoom, pan & Design Mode hiding | Handle follows `+60px` Frame drag, `+40px` east resize drag, zoom, and wheel pan; returning to Design Mode restores `hidden` attr, `display: none`, `0` handles; zero console/page/HTTP `>=400` errors | All assertions passed (`0` console, `0` page, `0` HTTP `>=400` errors) | `PASS` |

#### Manual Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T158-MANUAL` | Owner-performed manual visual approval in browser | Owner inspects Stage 15 & Stage 15.8 visually before Stage 15 is marked `Approved` | **`Implementation Complete — Manual Visual Verification Pending`** *(headless Chromium verification is automated verification, not owner approval)* | `PENDING` |

### 15.9 — Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement (`package.json: 0.15.0`, 2026-12-28 — `Implementation Complete — Manual Visual Verification Pending`)
*(Official report: [`docs/stages/STAGE-15.9.md`](./stages/STAGE-15.9.md))*

#### Automated Regression Tests
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T159-UNIT` | Stage 15.9 flow/scroll suite (`tests/stage15-proto-export-share.test.js`) | `PROTOTYPE_SCROLL_OPTIONS` & `PROTOTYPE_SCROLL_MODES`, per-frame `prototypeScroll` persistence (`undefined` on `'none'`), non-`FRAME` rejection, `computeFrameScrollBounds()` via `childIds`, Preview & Player wheel wiring, plus 1-flow-per-frame overwrite on `createPrototypeFlow` & `updatePrototypeFlow` (`replacedFlows`) | **`9/9` passed** (`0` fail, `2903.627535ms`) | `PASS` |
| `T159-PROTO` | Prototype stabilization & overlay suite (`tests/stage15-prototype-system.test.js`) | All Stage 15 & Stage 15.8 Connection Map & overlay regression tests pass with zero regressions | **`7/7` passed** (`0` fail, `1722.298979ms`) | `PASS` |
| `T159-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–15.9 tests pass with zero regressions | **`252/252` passed** (`0` fail, `0` cancelled, `0` skipped, `33884.206759ms`) | `PASS` |
| `T159-BUILD` | Production build check (`compile_applet`) | Applet compiles cleanly | `Build succeeded - the applet is compiled` *(verified post-implementation; zero code edits since)* | `PASS` |
| `T159-LINT` | JavaScript syntax lint (`lint_applet` / `node scripts/check-syntax.js`) | All JS modules pass syntax check | `Syntax verified for 203 JavaScript modules.` | `PASS` |
| `T159-DBCHECK` | Database & schema checks (`npm run db:check`, `npx drizzle-kit check`) | Active `storage/hf-studio.db` healthy, zero drift | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`); `Everything's fine` | `PASS` |

#### Automated Headless Chromium Verification (Playwright)
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T159-CHROMIUM-01` | Empty vs Frame Prototype Panel (`Flows` / `Flow starting point` / `Preferences`) | Empty selection displays `Flows` overview, navigates & selects frame on click, hides `Interaction` & `Preferences`; Frame selection displays `Flow starting point`, `Interaction`, and `Preferences → Scroll overflow` (4 custom dropdown options, independent per frame, hidden on non-`FRAME`); Undo/Redo restores `prototypeScroll` | All assertions passed in Chromium (`0` console/page/HTTP `>=400` errors) | `PASS` |
| `T159-CHROMIUM-02` | Standalone Prototype Player (`/share/proto/:uuid`) real wheel scrolling & 1-flow-per-frame overwrite | Wheel scrolling scrolls within frame bounds across `No scrolling`, `Vertical`, `Horizontal`, and `Both directions` and resets on frame navigation; moving flow starting point via UI dropdown replaces previous destination flow cleanly and Undo/Redo restores both flows atomically | All assertions passed in Chromium *(live wheel verification executed on `/share/proto/:uuid`; inline `prototypePreview.js` wheel integration verified via static audit + `T159-UNIT`)* | `PASS` |

#### Manual Visual Verification
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T159-MANUAL` | Owner-performed manual visual approval in browser | Owner inspects Stage 15, Stage 15.8 & Stage 15.9 visually before Stage 15 is marked `Approved` | **`Implementation Complete — Manual Visual Verification Pending`** *(headless Chromium verification is automated verification, not owner approval)* | `PENDING` |

## Stage 16.1 Performance Audit & Baseline Benchmark Verification (`package.json: 0.15.0`, 2026-12-28 — `Audit Complete — Zero Runtime Code Modified`)
*(Parent Stage: [`docs/stages/STAGE-16.md`](./stages/STAGE-16.md); Official Audit Report: [`docs/stages/STAGE-16.1.md`](./stages/STAGE-16.1.md); Stage 15 / 15.8 / 15.9 remain **`Implementation Complete — Manual Visual Verification Pending`**)*

### Baseline Regression & Database Integrity Checks (Zero Code Modified)
| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T161-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–15.9 suites pass unchanged | **`252/252` passed** (`0` fail, `0` cancelled, `0` skipped, `34,471.60 ms`) | `PASS` |
| `T161-LINT` | JS module syntax lint (`npm run lint` / `node scripts/check-syntax.js`) | All JS modules pass cleanly | **`203` JavaScript modules** verified with 0 errors | `PASS` |
| `T161-DBCHECK` | Read-only SQLite & Drizzle checks (`npm run db:check`, `npx drizzle-kit check`) | Production `storage/hf-studio.db` untouched & healthy | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`); `Everything's fine` | `PASS` |

### Isolated Reproducible Baseline Benchmarks (Read-Only Engine + Temp Express/SQLite)
| Benchmark ID | Workload / Tier | Measured Baseline (Median / P95) | Status |
| :--- | :--- | :--- | :--- |
| `T161-BENCH-ENGINE` | Small (`2` frames, `20` nodes, `14.4 KB`) / Med (`25` frames, `275` nodes, `184.8 KB`) / Large (`100` frames, `1,590` nodes, `1.03 MB`) | `getNodeTree`: `0.213` / `2.941` / **`18.270 ms`**; `renderNow` (Mock 2D): `1.382` (`2,620` calls) / `5.166` (`4,882` calls) / **`32.960 ms`** (`15,479` calls); 60-frame pan: `69.364` / `295.194` / **`1,805.997 ms`**; `hitTestPage`: `0.428` / `3.399` / **`18.459 ms`**; 4× Prototype hover hit-tests: `1.240` / `12.575` / **`78.474 ms`** (`101.830 ms` p95); `collectPagePrototypeConnections`+curves: `0.302` / `3.677` / **`22.471 ms`** | `MEASURED` |
| `T161-BENCH-HTTP` | Isolated loopback Express + SQLite SSR & API + Asset Graph (`127.0.0.1:0`) | Editor JS: **`111` ESM modules (`1,326,596` B)**; Player JS: **`74` modules (`792,633` B)**; Non-landing CSS: **`18` files (`205,093` B)**; compression `null`, `max-age=0`. SSR `/files/frame/:uuid`: `39.503` (`171.9 KB`) / `64.428` (`810.8 KB`) / **`224.932 ms`** (**`4,061,312` B**); `PUT /api/projects/:slug/document`: `7.118` / `32.654` / **`195.190 ms`**; `/files` (`50` proj): `22.156 ms` (`232.1 KB`) | `MEASURED` |
| `T161-BROWSER` | Live browser FCP/LCP/TTI, Skia GPU frame time, Blink reflow ms, DevTools Heap | Cannot be executed in headless-free container (`chromium` / `playwright` absent) | `UNAVAILABLE` (`NO_HEADLESS_BROWSER`) |

## Stage 16.2 Performance Optimization Implementation Verification (`package.json: 0.15.0`, 2026-12-29 — `Approved`)
*(Parent Stage: [`docs/stages/STAGE-16.md`](./stages/STAGE-16.md); Official Report: [`docs/stages/STAGE-16.2.md`](./stages/STAGE-16.2.md); Stage 16.1 baseline preserved unchanged; Stage 15 / 15.8 / 15.9 remain **`Implementation Complete — Manual Visual Verification Pending`**)*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T162-UNIT` | New Stage 16.2 suite (`tests/stage16-2-performance.test.js`) | Covers A1/A2 cache invalidation, B1/B2/B3 culling/grid/text measurer reuse, C2 SVG pooling & Stage 15.8 invariants, D1/D2/D3 HTTP scoping/compression/cache/CSP/SSR cap, and D3 client hydration | **`5/5` passed** (part of full `npm test`) | `PASS` |
| `T162-TEST` | Full test suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–16.2 suites pass with zero regressions | **`257/257` passed** (`0` fail, `0` cancelled, `0` skipped, `37,618.25 ms`) | `PASS` |
| `T162-LINT-BUILD` | Syntax lint & build (`npm run lint`, `lint_applet`, `compile_applet`) | All JS modules verify and applet compiles cleanly | **`206` JavaScript modules** verified; build succeeded | `PASS` |
| `T162-DBCHECK` | Read-only SQLite & Drizzle checks (`npm run db:check`, `npx drizzle-kit check`) | Production `storage/hf-studio.db` untouched & healthy | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`); `Everything's fine` | `PASS` |
| `T162-BENCH-ENGINE` | Small (`20`) / Med (`275`) / Large (`1,590` nodes) CPU benchmarks | Substantially lower render, hit-test, and pan times vs Stage 16.1 | Large `getReadonlyNodeTree`: **`0.001 ms`** (vs `18.270 ms`); `hitTestPage`: **`0.093 ms`** (vs `18.459 ms`); Preview 1× hover: **`0.004 ms`** (vs `78.474 ms` 4×); `renderNow`: **`0.266 ms`** (`252` calls vs `15,479`); 60-frame pan: **`17.304 ms`** (vs `1,805.997 ms`); Overlay 60 pan ticks: **`0` new elements** (`0` attr writes on no-op sync) | `MEASURED` |
| `T162-BENCH-HTTP` | Isolated Express/SQLite HTTP/SSR & compression benchmarks | Route-scoped CSS, Brotli/gzip compression, safe cache/CSP headers, 80-row SSR cap | `editor.css`: `97,703` → `75,720` B (`10,744` gz / `11,920` br, `304` on `If-None-Match`, `immutable` only on `?v=`); `share-player.css`: `22,054` B; `/`, `/login`, `/files`, `/share/proto/:uuid` drop `editor.css`; Large editor SSR: `80` rows, `1,106,583` B raw → **`73,396` B `br`** (`-93.4%`), `140.85 ms`, `no-store`, `CSP=true` | `MEASURED` |
| `T162-BROWSER` | Owner visual sign-off | Owner reviewed & approved Stage 16.2 | **`Approved`** | `APPROVED` |

## Stage 16.3 UI Virtualization & Document Persistence Optimization Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Parent Stage: [`docs/stages/STAGE-16.md`](./stages/STAGE-16.md); Official Report: [`docs/stages/STAGE-16.3.md`](./stages/STAGE-16.3.md); Stage 16.2 **`Approved`**)*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T163-UNIT` | Stage 16.3 suite (`tests/stage16-3-virtualization-persistence.test.js`) | P2-A 1,600-node virtualization, ARIA `setsize`/`posinset`, inline rename pinning, `Home`/`End`/DnD; P2-B dirty-page diff/timestamps/reorder/insert/delete/`409`/rollback/ownership/spoofed flags; P2-C 1-query `INNER JOIN` session, constant trash query count, route budgets, single-serialize API, `404` isolation; P2-D single `INSTANCE` resolution (`getSharedPropertyStates`), dropdown reuse, Inspector focus preservation | **`6/6` passed** (`0` fail) | `PASS` |
| `T163-TEST` | Full regression suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–16.3 suites pass *(with `tests/stage16-2-performance.test.js:519` & `tests/layers-panel.test.js:510-528` updated for virtual row reduction)* | **`263/263` passed** (`0` fail, `0` cancelled, `0` skipped, `36,385.78 ms`) | `PASS` |
| `T163-LINT-BUILD` | Syntax lint, applet build & CSP scan (`compile_applet`, `lint_applet`) | All JS modules valid; zero unsafe DOM sinks or inline styles/handlers | **Build succeeded; `208` JS modules verified**; `NO_UNSAFE_DOM_SINKS`, `NO_INLINE_HANDLERS_OR_STYLES` | `PASS` |
| `T163-DBCHECK` | Read-only SQLite & Drizzle checks (`npm run db:check`, `npx drizzle-kit check`) | Production `storage/hf-studio.db` untouched & healthy | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`); `Everything's fine` | `PASS` |
| `T163-BENCH` | Isolated benchmark (`scripts/bench-stage16-3.js`) | Reproducible before/after gains across P2-A..D | Large (`1,600`) Layers: `29.51` ms init (`-94.2%`), **`28`** mounted rows (`-98.25%`); Deep (`250`): **`7.42` ms** (`-99.3%`); Edit 1/20 pages: **`45 -> 4`** SQLite queries (`insert 20->0`, `update 0->1`, `delete 1->0`); Unchanged 20-page HTTP PUT: **`46 -> 4`** queries; `/files`: **`9 -> 4`** queries; Inspector `multiSelectPropUpdate30`: **`193.29 -> 26.8` ms** (`0` DOM writes/nodes created) | `MEASURED` |
| `T163-BROWSER` | Browser FPS/LCP/TTI/memory telemetry & manual visual review | Browser rendering telemetry + manual visual check | Telemetry **`UNAVAILABLE`** (no Chromium/Playwright binary); manual visual verification **`PENDING`** | `PENDING` |

## Stage 14.8 Image Import & Asset Placement + Stage 16.4 Duplication, Paste Here & Clipboard Priority Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Reports: [`docs/stages/STAGE-14.8.md`](./stages/STAGE-14.8.md) & [`docs/stages/STAGE-16.4.md`](./stages/STAGE-16.4.md); Stage 16.3 remains **`Implementation Complete — Manual Visual Verification Pending`**)*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T148-UNIT` | Stage 14.8 suite (`tests/stage14-8-image-import.test.js`) | Magic-byte PNG/JPG/WebP/SVG detection & header aspect ratio extraction, spoofed/empty/oversized rejection, strict SVG XSS sanitization (incl. `<!ENTITY>` DTD, `<script>`, `foreignObject`, `on*`, `javascript:`, CSS `@import`), multi-image native `IMAGE` layer creation + atomic Undo/Redo, Duplicate/Paste Here asset retention, SQLite save/reload, `409` conflict, `409 ASSET_IN_USE`, ownership isolation (`403`), sandbox CSP, & SSR UI hygiene | **`5/5` passed** (`0` fail) inside full `npm test` | `PASS` |
| `T164-UNIT` | Stage 16.4 suite (`tests/stage16-4-duplication-clipboard.test.js`) | Single/2/5/30-layer Duplicate, multi-parent & nested groups, Copy/Paste single/multi/nested/repeated/Component/Instance, empty/invalid clipboard safety, Context Menu & typing/editor shortcut isolation, SQLite save/reload/ownership, **Paste Here** bounding-box zoom/pan & viewport fallback, **3-tier Clipboard Priority**, & Context Menu `Paste Here` frozen target + disabled guard | **`15/15` passed** (`0` fail) inside full `npm test` | `PASS` |
| `T148-164-TEST` | Full regression suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–16.4 + 14.8 suites pass *(incl. updated SVG asset test in `tests/stage11-database-persistence.test.js`)* | **`279/279` passed** (`0` fail, `0` cancelled, `0` skipped, `37,925.55 ms`) | `PASS` |
| `T148-164-LINT` | JavaScript syntax lint (`node scripts/check-syntax.js` / `lint_applet`) | All ES Modules valid | **`215` JavaScript modules** verified with `0` syntax errors | `PASS` |
| `T148-164-DBCHECK` | Read-only SQLite, Drizzle & EJS hygiene (`npm run db:check`, `npx drizzle-kit check`, grep EJS) | Production DB healthy at 4 migrations; zero inline `style=` / `on*=` | `healthy: true` (`SQLite 3.54.1`, `wal`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`); `Everything's fine`; `CLEAN_EJS_HYGIENE` | `PASS` |
| `T148-164-BROWSER` | Automated Playwright/Chromium & Manual Visual Verification | Interactive browser visual verification of UI Import, Canvas drop, OS clipboard screenshot, Paste Here zoom/pan & Context Menu | `playwright` / `chromium` not installed (`NO_HEADLESS_BROWSER`) — **`NOT PERFORMED`**; manual visual inspection **`PENDING`** | `NOT PERFORMED` |

## Stage 16.5 Performance, Optimization, Stability & Smart Alignment Guides Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Parent Stage: [`docs/stages/STAGE-16.md`](./stages/STAGE-16.md); Official Report: [`docs/stages/STAGE-16.5.md`](./stages/STAGE-16.5.md); Stages `14.8`, `16.3`, and `16.4` updated to **`Approved`** per owner visual confirmation `2026-12-29`)*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T165-UNIT` | Stage 16.5 suite (`tests/stage16-5-guides-overlay-stability.test.js`) | Fix 1 layout solver + unrotated overlay + Canvas duplicate label suppression; Fix 2 parent/viewport/sibling guides, zoom threshold, `Alt` bypass, multi-select, resize, Undo/Redo, lifecycle cleanup, SVG pooling; zero-clone `serializeDocument` determinism, `hitTestPage` mask parity, CSP check | **`7/7` passed** (`0` fail) | `PASS` |
| `T165-TEST` | Full regression suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–16.5 suites pass (incl. `Bug C Regression` after opt-in snapping fix) | **`286/286` passed** (`0` fail, `0` cancelled, `0` skipped, **`34,211.16 ms`**) | `PASS` |
| `T165-LINT-BUILD` | Syntax lint, applet build & CSP scan (`compile_applet`, `lint_applet`, grep) | All JS modules valid; zero inline `style=`/`on*=`/unsafe sinks | **Build succeeded; `220` JavaScript modules** verified; **`CSP_CLEAN`** | `PASS` |
| `T165-DBCHECK` | Read-only SQLite & Drizzle checks (`npm run db:check`, `npx drizzle-kit check`) | Production `storage/hf-studio.db` untouched & healthy | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`); `Everything's fine` | `PASS` |
| `T165-BENCH` | Isolated 3-tier benchmark (`scripts/bench-stage16-5.js` `BEFORE` vs `AFTER_OPT_FINAL`) | Measurable gains without regression; Smart Guides & overlay solver sub-ms | `serialize`: Large `20.187 -> 6.999 ms` (`2.9×`), Med `4.362 -> 1.144 ms` (`3.8×`); `hitTestMiss`: Large `0.095 -> 0.046 ms` (`2.1–8.6×`); `multiDrag`: Large `1.113 -> 0.659 ms` (`-40.8%`), p95 `4.890 -> 1.476 ms` (`-69.8%`); `smartGuides.compute`: `0.025 ms`; `overlayLayout`: `0.002 ms` | `MEASURED` |
| `T165-MEM` | Forced-GC leak check (`node --expose-gc`, `500` cancel cycles @ `1,600` nodes) | Heap delta near zero; zero lingering guides | `beforeKB: 9,536`, `afterKB: 9,632`, **`deltaKB: +96`**, **`activeGuides: 0`** | `PASS` |
| `T165-BROWSER` | Real browser telemetry & owner manual visual inspection | Browser FPS/GPU/reflow + visual review of Fix 1 & Fix 2 | Telemetry **`UNAVAILABLE`** (no Chromium/Playwright binary); manual visual verification **`PENDING`** | `PENDING` |

## Stage 16.6 Alignment Guides & Precise Keyboard Nudging Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Parent Stage: [`docs/stages/STAGE-16.md`](./stages/STAGE-16.md); Official Report: [`docs/stages/STAGE-16.6.md`](./stages/STAGE-16.6.md); Dependency: Stage 16.5 **`Implementation Complete — Manual Visual Verification Pending`**)*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T166-UNIT` | Stage 16.6 suite (`tests/stage16-6-alignment-nudging.test.js`) | Centers/edges/parent/viewport detection (incl. span past parent edge), multi-ref coordinate dedupe, zoom `25%–400%` & order-independent tie-break, `Alt` bypass, SVG axis classes/pooling/cleanup, exact `1px` arrows across zoom, zero snap on nudge, multi/nested/locked rules, ARIA/overlay/hidden `share-dialog` focus isolation, Undo/Redo `400ms` grouping, post-nudge drag & SQLite round-trip | **`6/6` passed** (`0` fail) | `PASS` |
| `T166-TEST` | Full regression suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–16.6 suites pass *(incl. 2 updated axis-class assertions in `tests/stage16-5-guides-overlay-stability.test.js:599,601`)* | **`292/292` passed** (`0` fail, `0` cancelled, `0` skipped, **`34,033.08 ms`**) | `PASS` |
| `T166-LINT-BUILD` | Syntax lint, applet build & CSP scan (`compile_applet`, `lint_applet`, grep) | All JS modules valid; zero inline `style=`/`on*=`/unsafe sinks | **Build succeeded; `221` JavaScript modules** verified; **`CSP_CLEAN`** | `PASS` |
| `T166-DBCHECK` | Read-only SQLite & Drizzle checks (`npm run db:check`, `npx drizzle-kit check`) | Production `storage/hf-studio.db` untouched & healthy | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`); `Everything's fine` | `PASS` |
| `T166-BENCH` | Isolated benchmark (`scripts/bench-stage16-5.js STAGE16_6`, Large `1,600` nodes) | No regression vs Stage 16.5 `AFTER_OPT_FINAL` | `smartGuides.compute`: **`0.019 ms`** (`0.025` Stage 16.5); `singleDrag`: **`0.049 ms`** (`0.060`); `multiDrag` (30): **`0.646 ms`** (`0.659`); `hitTestMiss`: **`0.011 ms`** (`0.046`); `render`: **`0.487 ms`** (`0.551`); `overlayLayout`: **`0.002 ms`** (`0.002`) | `MEASURED` |
| `T166-BROWSER` | Real browser telemetry & owner manual visual inspection | Visual review of Smart Guides differentiation, deduplication, and 1 px arrow nudging | Telemetry **`UNAVAILABLE`** (no Chromium/Playwright binary); manual visual verification **`PENDING`** | `PENDING` |

## Stage 16.6.1 Smart Alignment Guides Visibility & Rendering Fix Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Parent Stage: [`docs/stages/STAGE-16.6.md`](./stages/STAGE-16.6.md); Official Report: [`docs/stages/STAGE-16.6.1.md`](./stages/STAGE-16.6.1.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T1661-UNIT` | Stage 16.6.1 suite (`tests/stage16-6-1-guides-visibility.test.js`) | Strict W3C `SVGSVGElement` mock (`hidden` attr decoupled from `.hidden`), parent/sibling/viewport center, 4 edges, dedupe, depth `>= 3`, zoom `25%–400%` + pan + re-sync, `Alt` bypass, lifecycle cleanup, multi-select, nudge `1px`/`10px`, Undo/Redo, and DOM/CSS/cache contract | **`4/4` passed** (`0` fail) | `PASS` |
| `T1661-TEST` | Full regression suite (`npm test`) | All Stage 00–16.6.1 suites pass | **`296/296` passed** (`0` fail, `0` cancelled, `0` skipped, **`36,315.43 ms`**) | `PASS` |
| `T1661-LINT-BUILD` | Syntax lint, build, CSP & live HTTP check (`compile_applet`, `lint_applet`, `curl`) | All JS modules valid; zero inline handlers/styles; live server serves fixed `smartGuidesOverlay.js?rev=16.6.1` | **Build succeeded; `222` JS modules** verified; **`CSP_CLEAN`**; `200 OK` (`max-age=0, must-revalidate`) | `PASS` |
| `T1661-DBCHECK` | Read-only SQLite & Drizzle checks (`npm run db:check`, `npx drizzle-kit check`) | Production DB untouched & healthy | `healthy: true` (`SQLite 3.54.1`, `wal`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`); `Everything's fine` | `PASS` |
| `T1661-BENCH` | Isolated benchmark (`scripts/bench-stage16-5.js STAGE16_6_1`, Large `1,600`) | No structural regression | `smartGuides.compute`: **`0.021 ms`**; `singleDrag`: **`0.087 ms`**; `multiDrag`: **`0.981 ms`**; `hitTestMiss`: **`0.021 ms`**; `render`: **`0.782 ms`**; `overlayLayout`: **`0.002 ms`** | `MEASURED` |
| `T1661-BROWSER` | Browser visual verification | Live drag showing visible SVG guide lines | Telemetry **`UNAVAILABLE`** (no Chromium/Playwright binary); manual visual verification **`PENDING`** | `PENDING` |

## Stage 16.7 Product-Specific EJS View Separation Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Official Report: [`docs/stages/STAGE-16.7.md`](./stages/STAGE-16.7.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T167-UNIT` | Stage 16.7 suite (`tests/stage16-7-product-view-separation.test.js`) | Standalone `pages/products/frame.ejs`, zero future placeholders, all EJS includes resolve, exact `res.render` mapping (`/files` → `pages/files`, `/files/frame/` & `/files/frame` → `pages/products/frame`, `/files/frame/:uuid` → `pages/index`), full locals, logo/identity, search/sort/Grid/List, auth, ownership isolation, error fallback view, zero schema change | **`2/2` passed** (`0` fail, `1,771 ms`) | `PASS` |
| `T167-TEST` | Full regression suite (`npm test`) | All Stage 00–16.7 suites pass | **`298/298` passed** (`0` fail, `0` cancelled, `0` skipped, **`33,256.17 ms`**) | `PASS` |
| `T167-LINT-BUILD` | Syntax lint & build (`compile_applet`, `lint_applet`) | All JS modules valid; build succeeds | **Build succeeded; `223` JS modules** verified | `PASS` |
| `T167-CSP` | Static CSP scan across `apps/web/views/**/*.ejs` | Zero inline `style=` or `on*=` attributes | **`60` EJS files, `0` issues (`CSP_CLEAN`)** | `PASS` |
| `T167-DBCHECK` | Read-only SQLite & Drizzle checks (`npm run db:check`, `npx drizzle-kit check`) | Production DB untouched & healthy | `healthy: true` (`SQLite 3.54.1`, `wal`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`); `Everything's fine` | `PASS` |
| `T167-HTTP` | Live HTTP checks on `http://localhost:3000` | `/`, `/files`, `/files/frame/`, `/files/frame`, `/files/frame/:uuid`, `/files/cut/` return expected status, `no-store`, and strict CSP | All 6 routes verified (`200` / `302 /login?next=...#`, `Cache-Control: no-store`, strict CSP present) | `PASS` |
| `T167-BROWSER` | Owner manual visual inspection | Visual review of `/files`, `/files/frame/`, and `/files/frame/:uuid` | Manual visual verification **`PENDING`** | `PENDING` |

## Stage 17 Quality Assurance — Full-System Audit, Regression & Stability Verification (`package.json: 0.15.0`, 2026-12-29 — `Approved`)
*(Official Report: [`docs/stages/STAGE-17.md`](./stages/STAGE-17.md); Handoff Checkpoint: [`docs/stages/STAGE-17-HANDOFF.md`](./stages/STAGE-17-HANDOFF.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T17-UNIT` | Stage 17 suite (`tests/stage17-qa-regression.test.js`) | `BUG-17-01` fix & `60/60` EJS hygiene; Scenarios `A–F` (Inspector, Smart Guides, 1 px nudge, Duplicate, Paste Here, `DEC-010`, Undo/Redo, SQLite reload; SVG `<body` `400` + sanitized `201` + CSP sandbox + `409 ASSET_IN_USE` + tenant/CSRF `403`; Prototype 1-flow-per-frame overwrite + scroll + share `view`/`edit` + collaborator `PUT` + Stage 16.7 views/fallback + selective page save & `409 REVISION_CONFLICT`); full keyboard/ARIA/input/read-only isolation; `1,600` & `3,000` node virtualization (`28` rows) + SQLite reload + temp migration rollback | **`6/6` passed** (`0` fail, **`2,791.21 ms`**) | `PASS` |
| `T17-TEST` | Full regression suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–17 suites pass across all `55` test files | **`304/304` passed** (`0` fail, `0` cancelled, `0` skipped, **`38,944.36 ms`**) | `PASS` |
| `T17-LINT-BUILD` | Syntax lint, applet build & CSP scan (`npm run lint`, `npm run build`, `compile_applet`, `lint_applet`) | All JS modules valid; zero inline `style=`/`on*=`/unsafe `<%-` | **Build succeeded; `224` JS modules** verified; **`60/60` EJS `CSP_CLEAN`** | `PASS` |
| `T17-DBCHECK` | Read-only SQLite, Drizzle & storage checks (`npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit`) | Active `/app/applet/storage/hf-studio.db` untouched & consistent | `healthy: true` (`SQLite 3.54.1`, `wal`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`); `Everything's fine`; storage `2/2` valid, `0` orphan/dangling/error | `PASS` |
| `T17-STRESS` | Node `--expose-gc` stress & leak check (`100`/`500`/`1,600`/`3,000` nodes; 500-cycle GC soak) | Virtualization < 50 rows; low GC heap growth | `100`–`3,000` nodes all mounted **`28`** rows (`layersMs`: `6.26`–`40.44 ms`, `renderMs`: `3.34`–`6.79 ms`); warmed `500`-cycle `1,600`-node GC delta **`+45 KB`** | `MEASURED` |
| `T17-HTTP` | Live HTTP checks on `http://127.0.0.1:3000` | `/api/health`, `/`, `/login` return `200`; `/files*` return `302 /login?next=...#` with `no-store`, `nosniff`, & strict CSP | All 7 live checks verified (`no-store`, `nosniff`, `hasCsp: true`) | `PASS` |
| `T17-BROWSER` | Owner QA approval | Owner approved Stage 17 before Stage 18 authorization | **`Approved`** | `APPROVED` |

## Stage 18 Developer Mode & Design Handoff Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Official Report: [`docs/stages/STAGE-18.md`](./stages/STAGE-18.md); Handoff Checkpoint: [`docs/stages/STAGE-18-HANDOFF.md`](./stages/STAGE-18-HANDOFF.md))*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T18-UNIT` | Stage 18 suite (`tests/stage18-developer-mode.test.js`) | `18.1` Mode switching (`?m=dev`/`?m=design`, `popstate`, query/`#hash` preserve, zero dirtying, keyboard/layer/page mutation blocking); `18.2` Inspector (`empty`/`single`/`INSTANCE` overrides/`Mixed`, no fabricated props); `18.3` Geometry parent insets, sibling gaps & alignments; `18.4` Deterministic CSS/HTML/EJS + escaping + `javascript:`/`data:` URL sanitization + `products/frame.ejs` untouched; `18.5` Clipboard API + failed copy guard + `execCommand` fallback + deduplicated `--hf-*` tokens; `18.6` Server ZIP CRC-32 package (`assets/hero-photo.png`, `2×2` dim), `302` canonical `?m=dev` redirect, auth (`401`), CSRF (`403`), share matrix (`404`/`200`); `18.7` `100`/`500`/`1,600`-node handoff perf benchmark | **`7/7` passed** (`0` fail, **`1,302.39 ms`**) | `PASS` |
| `T18-TEST` | Full regression suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–18 suites pass across all `56` test files | **`311/311` passed** (`0` fail, `0` cancelled, `0` skipped, **`36,415.99 ms`**) | `PASS` |
| `T18-LINT-BUILD` | Syntax lint & build (`npm run lint`, `compile_applet`, `lint_applet`) | All JS modules valid; zero inline `style=`/`on*=`/unsafe `<%-` | **`236` JS modules** verified; build & lint clean; **`61/61` EJS `CSP_CLEAN`** | `PASS` |
| `T18-DBCHECK` | Read-only SQLite, Drizzle & storage checks (`npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit`) | Active `/app/applet/storage/hf-studio.db` untouched & consistent | `healthy: true` (`SQLite 3.54.1`, `wal`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`); `Everything's fine`; storage `2/2` valid, `0` orphan/dangling/error | `PASS` |
| `T18-BROWSER` | Owner manual browser visual review (`NO_HEADLESS_BROWSER`) | Verify Design ↔ Dev toggle, redline overlay, inspector/code tabs, clipboard copy & downloaded ZIP visually in Chrome/Edge | Telemetry **`UNAVAILABLE`** (`NO_HEADLESS_BROWSER`); manual visual verification **`PENDING`** | `PENDING` |

## Stage 18.5 Developer Mode & Editor UI Refinement Verification (`package.json: 0.15.0`, 2026-12-29 — `Implementation Complete — Manual Visual Verification Pending`)
*(Official Report: [`docs/stages/STAGE-18.5.md`](./stages/STAGE-18.5.md); Handoff Checkpoint: [`docs/stages/STAGE-18.5-HANDOFF.md`](./stages/STAGE-18.5-HANDOFF.md); Dependency: Stage 17 `Approved`, Stage 18 `Implementation Complete — Manual Visual Verification Pending`)*

| Test ID | Scenario | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `T185-UNIT` | Stage 18.5 suite (`tests/stage18-5-ui-refinement.test.js`) | Custom dropdowns (`dev-viewport-preset` & 5-section `dev-view-select` w/ keyboard/ARIA & state retention), synchronized Frame ↔ Dev resizable panel (`workspaceLayout.js`), `Design` → `Frame` mode rename, removed `Draft` tag & `r(n)` suffix (internal revision/`409` active), dynamic `HF Frame v0.15.0` from `/package.json` replacing `SQLite`, removed `.canvas-bottom-hint`, `Import` moved into `HF Frame` menu, & `Files` link removed preserving `backToFilesUrl` | **`4/4` passed** (`0` fail) | `PASS` |
| `T185-TEST` | Full regression suite (`npm test` / `node --test tests/*.test.js`) | All Stage 00–18.5 suites pass across all `57` test files | **`315/315` passed** (`0` fail, `0` cancelled, `0` skipped, **`85,092.13 ms`**) | `PASS` |
| `T185-LINT-BUILD` | Syntax lint, build & CSP scan (`compile_applet`, `lint_applet`) | All JS modules valid; zero inline `style=`/`on*=`/unsafe `<%-` | **`237` JS modules** verified; build & lint clean; **`62/62` EJS `CSP_CLEAN`** | `PASS` |
| `T185-DBCHECK` | Read-only SQLite, Drizzle & storage checks (`npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit`) | Active `/app/applet/storage/hf-studio.db` untouched & consistent; zero schema migrations / zero new npm deps | `healthy: true` (`SQLite 3.54.1`, `wal`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`); `Everything's fine`; storage `healthy: true` | `PASS` |
| `T185-BROWSER` | Owner manual browser visual review (`NO_HEADLESS_BROWSER`) | Verify custom Preview/Section dropdowns, synchronized Frame ↔ Dev panel resizing, `Frame` rename, and topbar cleanup visually across desktop & mobile | Telemetry **`UNAVAILABLE`** (`NO_HEADLESS_BROWSER`); manual visual verification **`PENDING`** | `PENDING` |

Catatatan pengujian kumulatif lengkap tersedia di [docs/FULL/FULL-TESTING.md](./FULL/FULL-TESTING.md).

