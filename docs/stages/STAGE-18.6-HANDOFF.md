# STAGE 18.6 — Handoff Checkpoint

**Stage:** `18.6 — Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration`  
**Version:** `0.15.0` → **`0.16.0`** (`/package.json`)  
**Status:** **`Implementation Partially Complete — Runtime Migration Pending`**  
**Date:** `2026-12-29`

---

## Summary of Changes

### Code & Configuration
- **Non-Destructive Crop Model:**
  - `/packages/graphics-engine/src/fills.js` & `index.js`: `DEFAULT_IMAGE_CROP`, `MIN_IMAGE_CROP_SIZE`, `normalizeImageCrop`, `validateImageCrop`, strict `validateFill()` (legacy `crop: null`/omitted allowed).
  - `/packages/editor-core/src/image/imageCropOperations.js` & `index.js`: `CROP_HANDLE_IDS`, `CROP_ASPECT_PRESETS`, `getPrimaryImageFill`, `isCroppableImageNode`, `deriveInitialCropFromFill`, `applyCropAspectRatio`, `computeUndistortedNodeSize`, `computeFullImageRectInNodeLocal`, `resizeCropHandle`, `panCropImage`, `buildCroppedFills`, `commitImageCrop` (1 atomic `UPDATE_PROPERTY` Undo/Redo entry).
  - `/packages/canvas-engine/src/styleResolver.js`, `/packages/canvas-engine/src/thumbnailRenderer.js`, `/apps/web/public/js/core/thumbnailGenerator.js`: consistent normalized crop & `imageProvider` forwarding.
- **Interactive Crop Overlay & Editor Integration:**
  - `/apps/web/public/js/editor/imageCropOverlay.js`: CSP-safe DOM/CSSOM overlay (ghost image, 4 scrim panels, 8 rotation-aware handles, pan-inside-crop, `Freeform`/`1:1`/`4:3`/`3:2`/`16:9`, `Reset`/`Cancel`/`Apply`).
  - `/apps/web/views/partials/canvas-viewport.ejs`, `/apps/web/views/partials/inspector/fill.ejs`, `/apps/web/public/js/components/graphicsInspector.js`, `/apps/web/public/js/components/sidebar.js`, `/apps/web/public/js/components/layersPanel.js`, `/apps/web/public/js/core/keyboard.js`, `/apps/web/public/js/editor/viewport.js`, `/apps/web/public/js/core/app.js`, `/apps/web/public/css/editor.css`.
- **Top Navigation Refinement & Version Bump:**
  - `/apps/web/views/partials/topbar.ejs`: Exact order `[HF Frame dropdown] [Undo] [Redo] | [Title] [Saved] [HF Frame v0.16.0]`; removed `.topbar-center` and `<span class="doc-folder">`.
  - `/apps/web/views/pages/index.ejs`: Removed `docFolder` arg, bumped `app.js?rev=18.6`.
  - `/apps/web/public/css/layout.css`: Removed `.topbar-center`/`.doc-folder`, added `.topbar-history-group` & responsive breakpoints.
  - `/package.json`: `"version": "0.16.0"`, `"engines": { "node": ">=26.15.1" }`.
  - `/.nvmrc` & `/.node-version`: `26.15.1`.
  - `/bun.lock`: preserved untouched.
- **Tests & Bug Fixes:**
  - `BUG-18.6-01` (`imageCropOverlay.js`): recompute initial crop geometry when uncached/loading `FILL` images finish decoding (preserving user edits via `hasUserEdited`).
  - `BUG-18.6-02` (`graphicsInspector.js`): disable `"Crop image"` button in Dev Mode and for locked layers, with click-handler guards.
  - `/tests/stage18-6-image-crop-topbar.test.js` (`14/14` PASS, incl. `BUG-18.6-01`, `BUG-18.6-02`, isolated child-process HTTP persistence & `/files/frame/:uuid` SSR check).
  - `/tests/stage16-6-1-guides-visibility.test.js` (updated `app.js`/`viewport.js` `?rev=` regex to accept bumped revision tags; `4/4` PASS).

## Verification Snapshot
- `node --test tests/stage18-6-image-crop-topbar.test.js`: **`14/14` PASS**
- `node --test tests/stage18-5-ui-refinement.test.js`: **`4/4` PASS** (incl. `BUG-18.5-01` `site.css` cleanup)
- `node --test tests/stage18-developer-mode.test.js`: **`8/8` PASS** (incl. `BUG-18-01` uppercase `FIT` CSS)
- `node --test tests/stage16-6-1-guides-visibility.test.js`: **`4/4` PASS**
- Full `npm test` on **`Node.js v22.24.0`** (`58` test files): **`330/330` PASS** (`59,792.61 ms`)
- Full `npm test` on isolated **`Node.js v26.15.1`** (`58` test files, SHA-256 verified): **`330/330` PASS** (`54,242.33 ms`, `npm 11.21.3`, `ABI 147`, `SQLite 3.54.1`, zero native rebuild for `better-sqlite3 13.2.0`)
- `node scripts/check-syntax.js`: **`240` JS modules** clean (`v22.24.0` & `v26.15.1`)
- EJS CSP audit: **`62/62` views `CSP_CLEAN`**
- `npm run db:check`: `healthy: true`, `SQLite 3.54.1`, `4` migrations, `7` tables, `integrityOk: true` (`v22.24.0` & `v26.15.1`)
- `npx drizzle-kit check`: PASS

## Blockers / Pending Actions
1. **Active Runtime Migration to `Node.js 26.15.1`:** Isolated `v26.15.1` compatibility is **verified**, but Google AI Studio Preview runs **`v22.24.0`** (`GOOGLE_RUNTIME=nodejs22`, read-only `/usr/local/bin/node`). Deploy production/staging on `Node.js 26.15.1` and confirm live `node -v` + `/api/health`.
2. **Manual Visual Verification:** Complete the consolidated checklist in [`STAGE-18-18.5-18.6-VERIFICATION.md`](./STAGE-18-18.5-18.6-VERIFICATION.md) across `1440px`, `1280px`, `1024px`, and `360px × 800px` before approving Stage 18, 18.5, or 18.6 or starting Beta Release Readiness evaluation.

## Security & Preservation Notes
- `storage/hf-studio.db` and `storage/backups/` were never reset, deleted, or overwritten.
- Strict server-side crop validation rejects malformed `IMAGE` fill payloads (`400 INVALID_DOCUMENT_SNAPSHOT`).
- All dynamic crop overlay styles run via CSSOM with zero inline `style=` or `on*=` attributes in EJS templates.
