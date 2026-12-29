# STAGE 19.3 — Web to Frame Typography Fidelity & HF Frame Demo Workspace

**Project:** HF Studio / HF Frame  
**Parent Stage:** Stage 19 — Web to Frame  
**Prerequisites:** Stage 19, 19.1, and 19.2  
**Version:** `0.16.0` (single authoritative source: root `/package.json`)  
**Stage:** `19.3`  
**Status:** **`Implementation Complete — Manual Visual Verification Pending`**  
**Date:** `2026-12-29`  
**Runtime:** `Node.js v22.24.0` (AI Studio Preview; root `package.json` `engines.node` remains `>=22.0.0`)

> **Zero-AI Architecture Guarantee:** Stage 19.3 is 100% deterministic engineering with zero AI APIs, zero LLM calls, zero Vision models, zero AI Agents, zero Stage 20 code, zero new npm dependencies, and zero SQLite database migrations (all existing SQLite tables and `/storage/hf-studio.db` remain untouched).

> **Approval Policy:** Stages `19`, `19.1`, `19.2`, and `19.3` remain **`Implementation Complete — Manual Visual Verification Pending`** pending owner interactive browser visual sign-off.

---

## 1. Objectives & Delivered Scope

### Part B — Web to Frame Typography Fidelity & Missing Font Lock
- **Exact Font Preservation & Computed Typography Fidelity (`apps/server/src/services/webToFrame/captureEngine.js`, `packages/editor-core/src/webToFrame/colorAndStyle.js`, `packages/editor-core/src/webToFrame/layoutReconstructor.js`):**
  - Captures original declared `fontFamily`, actual resolved computed font family, font weights & variable weight ranges (`400 700`), italic/oblique styles, `fontSize`, exact `lineHeightPx` & `lineHeightRatio`, `letterSpacing`, `textDecoration`, `fontVariationSettings`, and `@font-face` descriptor metadata.
  - Preserves original font identity without silent visual substitution; matches descriptors against available custom fonts using `weight` ranges + `style`, emits explicit `FONT_FALLBACK` (`weight_or_style_mismatch` / missing family) diagnostics, preserves `metadata.fontInfo`, and summarizes missing fonts at document level via `collectDocumentMissingFonts(engine, { documentId })`.
- **Missing Font Descriptor Engine (`packages/text-engine/src/missingFonts.js`, `packages/text-engine/src/textRuns.js`, `packages/text-engine/src/index.js`, `apps/web/public/js/core/fontLoader.js`):**
  - Added pure descriptor matching & lock helpers (`doesFontDescriptorMatch`, `isFontDescriptorAvailable`, `getTextNodeMissingFonts`, `getTextRangeMissingFonts`, `collectDocumentMissingFonts`, `serializeDocument` support) honoring both custom-font descriptor availability and live `FontFace` loading state.
  - Extended `fontLoader.js` status tracking (`getFontLoadStatus`) so `fonts:loaded` and `fonts:updated` propagate load completion to the editor without page reloads.
- **Strict Missing Font Editing Lock (`apps/web/public/js/editor/textEditor.js`, `apps/web/public/js/components/inspector.js`, `apps/web/views/partials/inspector/typography.ejs`, `apps/web/public/css/editor.css`):**
  - **Whole Missing-Font Layer Lock:** Double-clicking or invoking `startEditing` on a `TEXT` node whose font descriptor is missing or failed prevents text/glyph editing (`{ locked: true }`), preserving geometry/position/rotation/overall opacity and locking typography controls + `fillColor`/`fillOpacity` in the Right Inspector.
  - **Mixed Healthy + Missing Runs Isolation:** Allows editing healthy runs while blocking `beforeinput` and rolling back overlapping `onInput` diffs against missing-font character ranges; locks typography controls in the Inspector whenever any missing run overlaps the active selection.
  - **Missing Font Warning Panel & Recovery:** Displays `[data-missing-font-panel]` with the missing descriptor(s) and `action:open-font-manager` quick action (prefilling font family/weight/style in Font Manager); immediately unlocks text editing and Inspector controls upon `fonts:updated` / `fonts:loaded`.

### Part C & D — Public HF Frame Demo Workspace (`/demo/frame`) & Browser IndexedDB Storage
- **Public Zero-Login Demo Route & Landing Integration (`apps/web/routes/webRoutes.js`, `apps/web/views/pages/landing.ejs`, `apps/web/views/pages/index.ejs`, `apps/web/views/partials/topbar.ejs`, `apps/web/views/components/demo-switcher-modal.ejs`, `apps/web/views/components/share-dialog.ejs`):**
  - Added landing CTA linking directly to `GET /demo/frame` (`200 OK` without authentication), serving the full interactive HF Frame editor shell (`#hf-frame-initial-document`, `"isDemo":true`, `"storageMode":"demo"`, `data-field="demo-badge"` badge, `Demo Workspace` local switcher modal, CSP-clean headers, zero inline styles/handlers/executable scripts).
  - Guarantees **zero SQLite writes** across all 7 database tables (`users`, `user_sessions`, `folders`, `documents`, `pages`, `assets`, `audit_logs`) during demo page loads, edits, asset imports, Web to Frame captures, and package operations.
- **Browser IndexedDB Workspace Engine & Portable `.hf-frame.json` Packages (`apps/web/public/js/core/demoIndexedDb.js`, `apps/web/public/js/core/demoPackage.js`, `apps/web/public/js/core/workspaceBackend.js`, `apps/web/public/js/components/demoSwitcher.js`, `apps/web/public/js/core/autosave.js`, `apps/web/public/js/core/app.js`, `apps/web/public/js/editor/{viewport,imageImporter,imageCache}.js`, `apps/web/public/js/components/{toolbar,developerPanel,exportPanel,fontManager,shareDialog}.js`):**
  - Implemented `createDemoIndexedDbStore` supporting starter seed creation, create/duplicate/rename/delete/list documents, auto-recreate fallback if all demo documents are deleted, magic-byte image & font validation (`detectImageMimeFromBytesClient`, `detectFontMimeFromBytesClient`), strict MIME mismatch rejection, SVG XSS sanitization, `DEMO_MAX_ASSET_BYTES` limits, SHA-256 deduplication with weight-range merging, and `409 ASSET_IN_USE` deletion guards across both flat `DocumentEngine` `snapshot.nodes` and legacy `page.nodes` layouts.
  - Implemented `buildDemoPackagePayload` and `validateAndPrepareDemoPackageImport` for portable `.hf-frame.json` (`DEMO_PACKAGE_FORMAT`, `DEMO_PACKAGE_SCHEMA_VERSION`) export/import with SHA-256 binary integrity checks (`PACKAGE_CORRUPT_HASH`), strict SVG validation (`INVALID_SVG_CONTENT`), and URL scheme sanitization (`javascript:` stripped).
- **Public Demo Web to Frame API (`apps/server/src/controllers/webToFrameController.js`, `apps/server/src/services/webToFrame/importService.js`, `apps/server/src/routes/apiRoutes.js`, `apps/web/public/js/editor/webToFrame.js`):**
  - Added `/api/demo/web-to-frame/status`, `POST /api/demo/web-to-frame/preview`, `GET/DELETE /api/demo/web-to-frame/previews/:previewId`, `GET /api/demo/web-to-frame/previews/:previewId/assets/:assetId`, and `POST /api/demo/web-to-frame/package` scoped by visitor token (`403 DEMO_VISITOR_TOKEN_INVALID`), protected by CSRF checks, dedicated rate limiting (`10 req/min`), strict SSRF/DNS/IP-pinning guards, and hard `403 DEMO_SERVER_WRITE_BLOCKED` on `confirmWebToFrameImport` in demo mode.
  - `createDemoWebToFramePackage` packages reconstructed Desktop/Mobile nodes, assets, fonts, and diagnostics directly for IndexedDB persistence without touching SQLite.

### Part E — Real Bugs Caught & Fixed During Verification
1. `packages/text-engine/src/missingFonts.js` & `packages/editor-core/src/webToFrame/layoutReconstructor.js`: Added `serializeDocument(documentId)` support in `collectDocumentMissingFonts` and passed `{ documentId }` from `reconstructWebToFrameDocument`.
2. `apps/web/public/js/core/demoIndexedDb.js` & `apps/web/public/js/core/demoPackage.js`: Added support for both `DocumentEngine` flat top-level `snapshot.nodes` arrays and legacy `page.nodes` arrays across font/asset collection, node counts, blank/duplicate helpers, and package import validation.
3. `apps/web/public/js/editor/imageCropOverlay.js`: Restored missing `const initialGeom = computeCropGeometry(imageWidth, imageHeight);`, fixing the `BUG-18.6-01` `ReferenceError` regression surfaced during the full `npm test` run.

---

## 2. Verification Summary

| Check | Command / Scope | Result |
| :--- | :--- | :--- |
| Stage 19.3 Suite | `tests/stage19-3-typography-demo-workspace.test.js` | **`5/5` PASS** (`22.8s`, isolated temp DB + real headless Chromium Desktop/Mobile capture) |
| Full Test Suite | `npm test` | **`347/348` PASS** (`74.6s`; sole failure is pre-existing Turn-1 `engines.node: '>=22.0.0'` vs `tests/stage18-6-image-crop-topbar.test.js:70` expecting `'>=26.15.1'`) |
| Syntax & Build | `npm run build` / `npm run lint` (`scripts/check-syntax.js`) | **`262` JS modules verified** (`0` syntax errors) |
| EJS CSP & Dialog Hygiene | Static scan across `65` `.ejs` templates & `63` JS files | **`0` inline `on*=`**, **`0` inline `style=`**, **`0` executable inline `<script>`**, **`0` `window.alert`/`open`/`confirm`/`prompt`** |
| DB & Storage Health | `npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit` | **Healthy** (`4` migrations, `7` tables, `invalidCount: 0`, `49/49` files valid, `0` orphans/dangling/missing; zero demo SQLite writes) |
| Manual Visual Verification | Interactive browser review of `/demo/frame`, missing-font lock UX, Web to Frame typography fidelity, and `.hf-frame.json` import/export | **Pending owner sign-off** |

---

## 3. Known Limitations & Remaining Work
- Root `package.json` `engines.node` remains `>=22.0.0` for the AI Studio Node.js `22.24.0` Preview container (causing the known Turn-1 check mismatch in `tests/stage18-6-image-crop-topbar.test.js:70`).
- Manual browser visual verification of Stages `19`, `19.1`, `19.2`, and `19.3` remains pending owner sign-off before updating approval status.
