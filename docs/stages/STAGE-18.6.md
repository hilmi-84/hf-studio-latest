# STAGE 18.6 — Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration

**Project:** HF Studio / HF Frame  
**Previous Version:** `0.15.0`  
**Current Version:** `0.16.0` (single authoritative source: root `/package.json`)  
**Stage:** `18.6`  
**Status:** **`Implementation Partially Complete — Runtime Migration Pending`**  
**Date:** `2026-12-29`  
**Dependencies:** Stage 17 (`Approved`), Stage 18 (`Implementation Complete — Manual Visual Verification Pending`), Stage 18.5 (`Implementation Complete — Manual Visual Verification Pending`)

> **Runtime Note:** The Google AI Studio Preview container runs **`Node.js v22.24.0`** (`GOOGLE_RUNTIME=nodejs22`, read-only `/usr/local/bin/node`, no `nvm` or runtime selector). Project configuration files (`package.json`, `.nvmrc`, `.node-version`) target **`Node.js 26.15.1`**. **Compatibility on actual `Node.js v26.15.1` IS verified** using an official SHA-256-checked `node-v26.15.1-linux-x64.tar.gz` binary in an isolated temp directory (`v26.15.1`, `npm 11.21.3`, `ABI 147`, `SQLite 3.54.1`, `better-sqlite3 13.2.0` Node-API prebuild requiring zero rebuild, `240` JS modules clean, **`330/330` tests PASS in `54.2 s`**). Because the active Preview/hosting runtime itself has **not** switched to `26.15.1` and owner manual visual review is still pending, **Stage 18.6 MUST remain `Implementation Partially Complete — Runtime Migration Pending`**. Do **not** mark Stage 18, 18.5, or 18.6 `Approved` yet.

---

## 1. Stage 18.6.1 — Interactive Image Crop Mode

### Entry & Interaction
- **Canvas Double-Click:** Double-clicking a croppable image layer (`RECTANGLE` with `IMAGE` fill) enters interactive Crop Mode (`apps/web/public/js/editor/viewport.js`). Single-click continues selecting normally; non-image double-click preserves existing behavior (`VECTOR` → vector edit, `TEXT` → inline text edit).
- **Layers Panel Double-Click:** Double-clicking a croppable image layer row selects the layer and emits `image:crop-enter` (`apps/web/public/js/components/layersPanel.js`, `sidebar.js` passing `isCroppableImageNode` via `layerOps` so direct Node imports stay decoupled).
- **Inspector Action:** Added `"Crop image"` action button (`data-action="image-crop-enter"`) in `apps/web/views/partials/inspector/fill.ejs` wired by `apps/web/public/js/components/graphicsInspector.js`.
- **Keyboard Isolation (`apps/web/public/js/core/keyboard.js`):** When `state.imageCropApi?.isActive?.()` is true, `Escape` cancels Crop Mode, `Enter` applies the crop, zoom shortcuts pass through, and destructive/nudge/tool shortcuts are blocked.

### Crop Overlay UI (`apps/web/public/js/editor/imageCropOverlay.js`)
- Pure DOM/CSSOM overlay mounted into `<div class="image-crop-overlay" data-image-crop-overlay hidden aria-label="Image crop editor">` (`apps/web/views/partials/canvas-viewport.ejs`). Zero inline HTML `style=`/`on*=` attributes (strict CSP compliant).
- Displays full uncropped ghost image behind 4 darkened exterior scrim panels, crisp crop frame with rule-of-thirds grid, 4 corner + 4 edge rotation-aware resize handles, pan-inside-crop interaction, and floating toolbar.
- **Aspect Ratio Presets:** `Freeform`, `1:1`, `4:3`, `3:2`, `16:9` (computed without distorting the source image).
- **Actions:** `Apply` (commits 1 atomic Undo/Redo history entry), `Cancel` / `Escape` (0 history entries, restores prior state), `Reset` (restores `{ x: 0, y: 0, width: 1, height: 1 }`).
- **Lifecycle Sync:** Selection overlay and labels hide during active crop; overlay exits safely on `dev:mode-changed`, `overlay:close-all`, `layer:structure-changed`, `node:preview-updated`, `history:applied`, `page:changed`, and `destroy()`.

---

## 2. Stage 18.6.2 — Non-Destructive Image Crop Model

- **Asset Preservation:** Original asset (`fill.assetId` and `storage/assets/*`) is never modified or duplicated. Zero database schema migrations required.
- **Shared Crop Helpers (`packages/graphics-engine/src/fills.js`, re-exported via `index.js`):**
  - `DEFAULT_IMAGE_CROP` (`{ x: 0, y: 0, width: 1, height: 1 }`)
  - `MIN_IMAGE_CROP_SIZE`
  - `normalizeImageCrop(crop)` — safely clamps normalized coordinates into `[0, 1]` without overflow.
  - `validateImageCrop(crop)` — strictly validates finite bounds (`x >= 0`, `y >= 0`, `width >= MIN`, `height >= MIN`, `x + width <= 1`, `y + height <= 1`).
  - `createImageFill()` & `computeImageDrawRects()` use normalized crop rectangles consistently.
  - `validateFill()` strictly rejects malformed `scale`, `offsetX`, `offsetY`, and non-null `crop` values while continuing to accept legacy documents with omitted or `crop: null`.
- **Editor Operations (`packages/editor-core/src/image/imageCropOperations.js`, re-exported via `index.js`):**
  - `CROP_HANDLE_IDS`, `CROP_ASPECT_PRESETS`, `getPrimaryImageFill`, `isCroppableImageNode`, `deriveInitialCropFromFill`, `applyCropAspectRatio`, `computeUndistortedNodeSize`, `computeFullImageRectInNodeLocal`, `resizeCropHandle`, `panCropImage`, `buildCroppedFills`, `commitImageCrop`.
  - `commitImageCrop()` records exactly **1 atomic `UPDATE_PROPERTY` entry** using `recordNodePatchIfChanged` (object signature) for clean Undo/Redo.
- **Consistent Rendering Pipeline:**
  - `packages/canvas-engine/src/styleResolver.js` uses `normalizeImageCrop(fill.crop)`.
  - `packages/canvas-engine/src/thumbnailRenderer.js` adds `imageProvider = null` to `renderSnapshotThumbnail()` and forwards it to `renderPageTree()`.
  - `apps/web/public/js/core/thumbnailGenerator.js` forwards `state.imageCache.getImageEntry` so cropped thumbnails match Canvas, Prototype/Share, and PNG/JPG/PDF exports.

---

## 3. Stage 18.6.3 — Backend & Persistence Verification

- Server-side snapshot validation rejects malformed `IMAGE` fill crop rectangles with **`400 INVALID_DOCUMENT_SNAPSHOT`** (verified via isolated HTTP test against a temporary `HF_STUDIO_DB_PATH`/`HF_STUDIO_STORAGE_DIR` child process so production `storage/hf-studio.db` is untouched).
- Valid normalized crop snapshots persist with `200 OK` and preserve project metadata, `revision` optimistic concurrency, CSRF/Origin checks, and ownership isolation.
- Database health (`npm run db:check`): `healthy: true`, `SQLite 3.54.1`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`.
- Drizzle schema check (`npx drizzle-kit check`): passed cleanly (`Everything's fine`).

---

## 4. Stage 18.6.4 — Top Navigation Refinement

- **Exact Element Order (`apps/web/views/partials/topbar.ejs`):**
  `[HF Frame dropdown] [Undo] [Redo] | [Title] [Saved] [HF Frame v0.16.0]`
- Moved `Undo` and `Redo` into `.topbar-history-group` inside `.topbar-left` separated by `.topbar-divider`; removed `.topbar-center`.
- Removed `<span class="doc-folder">· Drafts</span>` and obsolete `.doc-folder` / `.topbar-center` CSS from `apps/web/public/css/layout.css` and `apps/web/public/css/editor.css` (and unused `docFolder` arg in `apps/web/views/pages/index.ejs`), while keeping project names containing `"Draft"` (e.g., `"Draft Crop Spec"`) and backend `folderName` metadata untouched.
- Added responsive layout breakpoints across desktop, tablet, and mobile viewports (`1120px`, `768px`, `740px`, `640px`, `480px`).
- **Version Bump:** Root `/package.json` updated `0.15.0` → **`0.16.0`** (dynamically read by `workspaceService.js` for `/api/health`, SSR `topbar.ejs`, and `About HF Frame`). Cache-busting imports bumped to `?rev=18.6` (`index.ejs` → `app.js` → `viewport.js`).

---

## 5. Stage 18.6.5 — Node.js 26.15.1 Migration

| Artifact | Updated Value | Verification |
| :--- | :--- | :--- |
| `/package.json` | `"engines": { "node": ">=26.15.1" }` | Verified in `tests/stage18-6-image-crop-topbar.test.js` |
| `/.nvmrc` | `26.15.1` | Created |
| `/.node-version` | `26.15.1` | Created |
| `/bun.lock` | Preserved intact | Verified present (`38,932` bytes) |
| **Isolated `Node.js v26.15.1` Probe** | Official tarball SHA-256 `OK` (`npm 11.21.3`, `ABI 147`, `SQLite 3.54.1`) | **Compatibility VERIFIED (`330/330` PASS, `0` rebuild for `better-sqlite3` Node-API)**; temp dir cleaned |
| **Active AI Studio Preview Runtime** | **`Node.js v22.24.0`** (`GOOGLE_RUNTIME=nodejs22`, read-only `/usr/local/bin/node`) | **Preview runtime migration pending (platform-managed)** |

No unnecessary dependencies were added, and zero frameworks/bundlers were introduced.

---

## 6. Automated QA Results & Defect Fixes (`2026-12-29`)

### Defects Fixed During Master Verification
- **`BUG-18.6-01` (`apps/web/public/js/editor/imageCropOverlay.js`)**: Entering Crop Mode on an uncached or still-loading `FILL` image did not recompute `initialCrop`, `workingCrop`, `fullCenter`, `fullWidth`, and `fullHeight` after `ghostImg` decoded. Extracted `computeCropGeometry()`, attached `load` listener before `src` assignment for uncached/loading images, added `session === currentSession` identity check, and tracked `session.hasUserEdited` so user edits are never overwritten. Added behavioral regression test in `tests/stage18-6-image-crop-topbar.test.js`.
- **`BUG-18.6-02` (`apps/web/public/js/components/graphicsInspector.js`)**: `"Crop image"` button stayed enabled when `state.activeBottomMode === 'dev'` or the primary selected image layer was locked. Disabled the button under both conditions and added matching guards inside the click handler. Added regression test in `tests/stage18-6-image-crop-topbar.test.js`.

### Test Matrix

| Check | Result |
| :--- | :--- |
| `node --test tests/stage18-6-image-crop-topbar.test.js` | **`14/14` PASS** (incl. `BUG-18.6-01`, `BUG-18.6-02`, isolated HTTP `400`/`200`, `/api/health` `0.16.0`, `/files/frame/:uuid` SSR) |
| `node --test tests/stage18-5-ui-refinement.test.js` | **`4/4` PASS** (incl. `BUG-18.5-01` `site.css` cleanup) |
| `node --test tests/stage18-developer-mode.test.js` | **`8/8` PASS** (incl. `BUG-18-01` uppercase `FIT` CSS) |
| `node --test tests/stage16-6-1-guides-visibility.test.js` | **`4/4` PASS** (updated `app.js`/`viewport.js` `?rev=` assertion to accept semver revision tags after bump to `18.6`) |
| Full `npm test` on **`Node.js v22.24.0`** (`58` test files) | **`330/330` PASS** (`0` fail, `0` skipped, `59,792.61 ms`) |
| Full `npm test` on isolated **`Node.js v26.15.1`** (`58` test files) | **`330/330` PASS** (`0` fail, `0` skipped, `54,242.33 ms`, SHA-256 verified) |
| `node scripts/check-syntax.js` (`lint` / `build`) | **`240`** JavaScript modules syntax clean (`v22.24.0` & `v26.15.1`) |
| EJS CSP Hygiene Audit (`apps/web/views`) | **`62/62`** templates `CSP_CLEAN` (`0` inline `style=`, `0` inline `on*=`, `0` raw `<%-`) |
| `npm run db:check` | `healthy: true`, `SQLite 3.54.1`, `4` migrations, `7` tables, `integrityOk: true`, `foreignKeyViolations: []` (`v22.24.0` & `v26.15.1`) |
| `npx drizzle-kit check` | PASS (`Everything's fine`) |
| Browser Visual Verification | **Pending** (no Chromium binary in container; see [`STAGE-18-18.5-18.6-VERIFICATION.md`](./STAGE-18-18.5-18.6-VERIFICATION.md)) |
| Active Preview / Hosting Runtime (`26.15.1`) | **Pending** (AI Studio Preview remains `v22.24.0`; target hosting must deploy `26.15.1`) |

---

## 7. Manual Visual Verification Checklist

1. **Image Crop Entry & Exit:** Double-click an image on Canvas and in the Layers panel to enter Crop Mode; verify single-click still selects normally and non-image double-click preserves Vector/Text edit; verify `"Crop image"` button in Fill Inspector works.
2. **Crop Overlay & Interactions:** Verify darkened scrim, visible ghost image, rule-of-thirds grid, 4 corner + 4 edge handles, pan-inside-crop, zoom (`25%`–`400%`), and rotated image alignment.
3. **Presets & Actions:** Test `Freeform`, `1:1`, `4:3`, `3:2`, `16:9` (no distortion), `Reset`, `Cancel`/`Escape` (0 history entries), and `Apply`/`Enter` (1 atomic Undo/Redo entry).
4. **Cross-View Consistency:** Confirm cropped image matches across Canvas, Thumbnail, Prototype/Share, and PNG/JPG/PDF export after reload.
5. **Top Navigation:** Verify exact order `[HF Frame dropdown] [Undo] [Redo] | [Title] [Saved] [HF Frame v0.16.0]`, absence of `· Drafts` and `.topbar-center`, preservation of project titles containing `"Draft"`, and responsiveness at `1440px`, `1280px`, `1024px`, `768px`, and `360px`.
6. **Node.js `26.15.1` Target Runtime:** Execute full `npm test`, `npm run db:check`, and live server startup on an actual `Node.js 26.15.1` environment before approving runtime migration.

---

## 8. Acceptance Criteria

- [x] Interactive Crop Mode via Canvas double-click, Layers double-click, and Fill Inspector button.
- [x] Non-destructive normalized `crop: { x, y, width, height }` preserving original `assetId` and legacy compatibility.
- [x] Strict client + server validation rejecting malformed crop/scale/offset (`400 INVALID_DOCUMENT_SNAPSHOT`).
- [x] Thumbnail, Canvas, Prototype/Share, and Export crop consistency.
- [x] Refined topbar order with `v0.16.0` dynamic version and zero `· Drafts` / `.topbar-center`.
- [x] Strict CSP compliance (`62/62` EJS views `CSP_CLEAN`, DOM/CSSOM overlay).
- [x] Config files updated to target `Node.js 26.15.1` (`package.json`, `.nvmrc`, `.node-version`).
- [x] Isolated `Node.js v26.15.1` compatibility verified (SHA-256 verified, `330/330` tests PASS, `db:check` healthy, zero native rebuild).
- [ ] **Pending:** Active Preview / production hosting runtime running **`Node.js 26.15.1`** (AI Studio Preview runs `v22.24.0`).
- [ ] **Pending:** Owner manual visual review and approval — see consolidated checklist [`STAGE-18-18.5-18.6-VERIFICATION.md`](./STAGE-18-18.5-18.6-VERIFICATION.md).
