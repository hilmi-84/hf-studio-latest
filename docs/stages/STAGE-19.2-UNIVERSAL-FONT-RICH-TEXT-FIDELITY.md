# STAGE 19.2 — Universal Font Import, Rich Text Color Editing & Web Reconstruction Fidelity

**Project:** HF Studio / HF Frame  
**Parent Stage:** Stage 19 — Web to Frame  
**Prerequisite:** Stage 19.1  
**Version:** `0.16.0` (single authoritative source: root `/package.json`)  
**Stage:** `19.2`  
**Status:** **`Implementation Complete — Manual Visual Verification Pending`**  
**Date:** `2026-12-29`  
**Runtime:** `Node.js v22.24.0` (AI Studio Preview; `package.json` `engines.node` remains `>=22.0.0`)

> **Zero-AI Architecture Guarantee:** Stage 19.2 is 100% deterministic engineering with zero AI/LLM/Vision/Agent calls, zero new npm dependencies, and zero database migrations (reuses the existing `assets` table and `documents.metadata_json.customFonts`).

> **Approval Policy:** Stages `19`, `19.1`, and `19.2` remain **`Implementation Complete — Manual Visual Verification Pending`** pending owner interactive browser visual sign-off.

---

## 1. Objectives & Delivered Scope

### Task A — Universal Custom Font Import & Management
- **Backend API & Service (`apps/server/src/services/assetService.js`, `apps/server/src/controllers/assetController.js`, `apps/server/src/routes/apiRoutes.js`):**
  - Added `GET /api/projects/:slug/fonts`, `POST /api/projects/:slug/fonts`, and `DELETE /api/projects/:slug/fonts/:assetId` protected by `requireAuth`, `requirePasswordChanged`, CSRF checks, ownership isolation, `Cache-Control: private, no-store`, and `X-Content-Type-Options: nosniff`.
  - Added `sanitizeCustomFontFamily`, `normalizeFontWeightDescriptor`, `mergeFontWeightRanges`, `getFontFormatLabel`, `collectUsedFontFamiliesInPages`, `listDocumentFonts`, `uploadProjectFont` (binary magic-byte validation for WOFF2/WOFF/TTF/OTF incl. SFNT `numTables` bounds, `2 MiB` cap, SHA-256 deduplication merging weight ranges, atomic `wx` write + DB tx + rollback unlink, audit log), and `removeProjectFont` (`409 ASSET_IN_USE` delete guard + disk cleanup).
- **Generic CSS Font Families (`packages/text-engine/src/constants.js`):**
  - Added `GENERIC_CSS_FONT_FAMILIES` (`system-ui`, `ui-sans-serif`, `ui-serif`, `ui-monospace`, `ui-rounded`, `cursive`, `fantasy`), growing `FONT_FAMILIES.length` from `9` to `16`.
- **UI & Font Loading (`apps/web/views/components/font-manager-modal.ejs`, `apps/web/public/js/components/fontManager.js`, `apps/web/public/js/core/fontLoader.js`, `typography.ejs`, `topbar.ejs`, `index.ejs`, `app.js`, `inspector.js`, `prototypePlayer.js`, `thumbnailGenerator.js`):**
  - CSP-clean dark UI3 Font Manager modal (multi-file upload, family/weight/style fields, format/weight/`In use`/Remove rows, built-in family listing, safe DOM APIs only).
  - Status tracking (`getFontLoadStatus`, `awaitPendingCustomFonts`, `onError`), automatic inspector sync on `fonts:updated` / `fonts:loaded`, Prototype Player custom font loading, and thumbnail font awaiting.
- **Developer Mode Handoff (`packages/editor-core/src/dev/devHandoffPackage.js`, `apps/server/src/controllers/handoffController.js`):**
  - Emits `@font-face` CSS rules, manifest `fonts` entries, `fontCount` report metadata, and bundles referenced font binaries under `fonts/` inside the handoff ZIP.

### Task B — Single-Node Multi-Color Rich Text Live Editing
- **Inline Mirrored Rich-Text Backdrop (`apps/web/views/partials/canvas-viewport.ejs`, `apps/web/public/js/editor/viewport.js`, `apps/web/public/js/editor/textEditor.js`, `apps/web/public/css/editor.css`):**
  - CSP-safe mirrored `<div class="text-editor-backdrop">` rendered via `createElement` + `textContent` (zero `innerHTML`), showing live multi-color/font runs while editing a single `TEXT` node.
  - Preserves `lastSelectionRange` across clicks into the right inspector, color picker, font manager modal, and custom select menus.
  - Safe internal `application/x-hf-frame-richtext` copy/cut/paste validated via `normalizeTextRuns(..., { allowCustomFont: true })` (never parses or trusts pasted HTML).
- **Custom Font Survival & Rendering (`packages/text-engine/src/textRuns.js`, `packages/canvas-engine/src/shapeRenderer.js`):**
  - Passed `{ allowCustomFont: true }` inside `adjustTextRunsForEdit` so custom fonts survive typing, deleting, and pasting.
  - Updated underline/strikethrough Y offset inside `renderTextNode` to follow `segFontSize`.
- **Undo/Redo Bug Fix (`packages/document-engine/src/engine.js`):**
  - Fixed a real Undo bug discovered by Stage 19.2 tests: when reverting a `TEXT` node back to a plain snapshot whose `text` object lacked a `runs` property, `updateNode` previously merged stale `node.text.runs` back in. Full text snapshots without `runs` now clear stale runs cleanly.

### Task C & D — Web to Frame Reconstruction Fidelity & Grouped Diagnostics
- **Color, Gradient & Font Mapping (`packages/editor-core/src/webToFrame/colorAndStyle.js`):**
  - Added `hsl`/`hsla` parsing in `parseCssColor`.
  - Added `parseCssAngleDeg` (`deg`, `rad`, `grad`, `turn`), dual-position stops, bounds-aware `px`/`%` stop normalization, bounded `repeating-linear-gradient` (max 64 stops), and bottom-to-top multi-layer `parseCssLinearGradients`.
  - Matched `GENERIC_CSS_FONT_FAMILIES` with `approximated: i > 0` so standalone generic fonts emit zero `FONT_FALLBACK` warnings while `'CustomUnknown, sans-serif'` honestly warns for `'CustomUnknown'`.
- **Canvas Backdrop Blur Fallback (`packages/canvas-engine/src/shapeRenderer.js`):**
  - Added `extractBackdropBlurPx` and `paintBackdropBlur` using a reusable clipped offscreen scratch canvas with graceful no-op fallback when `ctx.filter` or canvas backing is unavailable.
- **Capture, Reconstruction & Diagnostics (`apps/server/src/services/webToFrame/{captureEngine,assetExtractor}.js`, `packages/editor-core/src/webToFrame/layoutReconstructor.js`, `apps/web/public/js/editor/webToFrame.js`):**
  - Captured sanitized `iframe` metadata (`http:`/`https:` only, credentials stripped), CSS Grid item placement (`gridColumnStart/End`, `gridRowStart/End`, `justifySelf`, `alignSelf`), sticky/fixed `zIndex` + `scrollBehavior: 'viewport-pin-metadata'`, and `sourceTransition`.
  - Rendered `IFRAME` as an isolated placeholder `FRAME` (`IFRAME_PLACEHOLDER`, group `Embedded Content`).
  - Preserved `layout` metadata on leaf `RECTANGLE`/`ELLIPSE` nodes in `layoutReconstructor.js` (bug fix discovered by Stage 19.2 tests).
  - Aggregated CSS transitions into one `CSS_TRANSITION_SUMMARY` diagnostic per viewport (`Motion`), classified all diagnostics under `Fonts`, `Layout`, `Effects`, `Motion`, `Embedded Content`, `Assets`, or `General`, and grouped/deduplicated them in the preview modal using safe DOM APIs.

---

## 2. Verification Summary

| Check | Command / Scope | Result |
| :--- | :--- | :--- |
| Stage 19.2 Suite | `tests/stage19-2-universal-font-rich-text-fidelity.test.js` | **`3/3` PASS** (isolated temp `HF_STUDIO_DB_PATH` & `HF_STUDIO_STORAGE_DIR`) |
| Stage 19 / 19.1 / Text Regressions | `stage19-1`, `stage19`, `text-engine`, `text-editor` | **ALL PASS** (`6/6`, `4/4`, `3/3`, `2/2`) |
| Full Test Suite | `npm test` | **`342/343` PASS** (sole failure: pre-existing Turn-1 `engines.node: '>=22.0.0'` vs Stage 18.6 test expectation `'>=26.15.1'`) |
| Syntax & Build | `npm run build` (`scripts/check-syntax.js`) | **`256` JS modules verified** |
| EJS CSP Hygiene | Static inline `style=` / `on*=` scan | **`0` violations** across all `.ejs` templates (incl. `font-manager-modal.ejs`) |
| DB & Storage Health | `npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit` | **Healthy** (`4` migrations, `7` tables, `21/21` valid files, `0` orphans/missing) |
| Manual Visual Verification | Interactive browser review of Font Manager, rich-text live editing, backdrop blur, and grouped diagnostics | **Pending owner sign-off** |

---

## 3. Known Limitations & Remaining Work
- `package.json` `engines.node` remains `>=22.0.0` for the AI Studio Node.js `22.24.0` runtime (mismatching `tests/stage18-6-image-crop-topbar.test.js:70` expectation `>=26.15.1`).
- Manual visual browser verification of Stage `19`, `19.1`, and `19.2` remains pending owner sign-off before any approval status change.
