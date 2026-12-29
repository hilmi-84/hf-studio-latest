# STAGE 18.5 — Developer Mode & Editor UI Refinement

**Status:** **`Implementation Complete — Manual Visual Verification Pending`**  
**Version:** `0.15.0`  
**Date:** 2026-12-29  
**Dependencies:** Stage 17 (`Approved`), Stage 18 (`Implementation Complete — Manual Visual Verification Pending`)  
**Roadmap Context:**
- Stage 17 — Quality Assurance: `Approved`
- Stage 18 — Developer Mode & Design Handoff: `Implementation Complete — Manual Visual Verification Pending`
- Stage 18.5 — Developer Mode & Editor UI Refinement: `Implementation Complete — Manual Visual Verification Pending`
- Stage 19 — HTML to Design Importer: `Planned`
- Stage 20 — AI Design Agent System: `Planned`

---

## 1. Scope Implemented

Stage 18.5 refines Developer Mode and HF Frame topbar/canvas editor chrome directly on top of Stage 18 without re-implementing Developer Mode or removing any Stage 1–18 capability:

1. **Custom Dropdown for Developer Preview (`custom-dropdown.ejs`, `dropdown.js`, `dropdowns.css`, `developer.ejs`, `developerPanel.js`):**
   - Replaced the native `<select id="dev-viewport-preset">` control with the reusable UI3 dark `custom-dropdown` component (`role="combobox"`, floating `role="listbox"`, `.hf-select-option`, checkmark indicator, and full keyboard navigation: `ArrowDown`, `ArrowUp`, `Home`, `End`, `Enter`, `Space`, `Escape`, `Tab`, typeahead).
   - Preserved all 4 presets (`Canvas (Actual)`, `Desktop · 1440×900`, `Tablet · 768×1024`, `Mobile · 375×812`) and `devOverlay.setViewportPreset()` behavior.
2. **Developer Inspection Sections Consolidated into Reusable Custom Dropdown (`developer.ejs`, `developerPanel.js`):**
   - Replaced the 5 horizontal `.dev-subtabs` buttons (`Inspect`, `Code`, `Tokens`, `Assets`, `Export`) with a second instance of the reusable `custom-dropdown` (`dev-view-select`), visually highlighting the active section and preserving `activeSubTab`, `activeCodeTab`, `useTokensInCss`, `activeScope`, and loaded assets across switches.
3. **Developer Panel Resizable & Synchronized with Frame Mode (`developer-mode.css`, `workspaceLayout.js`):**
   - Removed the fixed desktop `.hf-fig-app.is-dev-mode .hf-fig-inspector { width: clamp(...); }` override so both Frame Mode and Developer Mode share the single `--hf-fig-inspector-width` / `rightPanelWidth` / `localStorage` source of truth managed by `workspaceLayout.js` (`min: 200px`, `max: 420px`, `minCanvasWidth: 320px`).
   - Preserved panel width across Frame ↔ Dev switches and verified responsive `<= 740px` mobile panel adaptation with wrapped `.dev-code-toolbar` / `.dev-section-actions` and constrained `.dev-prop-value`.
4. **Rename `Design` Mode → `Frame` (`bottom-toolbar.ejs`, `right-inspector.ejs`, `imageImporter.js`, `share-dialog.ejs`, `shareDialog.js`, `modeController.js`):**
   - Updated mode switcher text to **`Frame`** (`data-tooltip="Frame Mode"`, `aria-label="Frame mode"`), right inspector tab to **`Frame`**, image importer Dev-mode warning to `'Switch to Frame mode to import images.'`, and share hint to `'Includes both Frame view and interactive Prototype Player.'` while keeping `HF Frame`, `HF Frame — Design Editor`, general design terms (`Design Tokens`), and internal `?m=design` / `data-bottom-mode="design"` compatibility keys intact.
5. **Topbar `Draft` & `Saved` Cleanup (`topbar.ejs`, `autosave.js`, `editor.css`):**
   - Structurally removed `.doc-draft-tag` (`Draft` badge) and its CSS while leaving database `documents.status` and draft persistence untouched.
   - Kept `Saved` as the live save-status indicator while removing the `· r(n)` revision suffix from SSR HTML and `autosave.js` UI text; internal `currentRevision`, `expectedRevision`, `doc:autosaved`, and `409 REVISION_CONFLICT` remain fully active.
6. **Replace `SQLite` with Application Version (`workspaceService.js`, `webRoutes.js`, `shareController.js`, `topbar.ejs`, `toolbar.js`, `app.js`, `head.ejs`):**
   - Read `version` dynamically from root `/package.json` (`0.15.0`) via `getAppVersion()` and exposed `appVersion` in `getSystemHealth()` and `projectMetaJson`.
   - Replaced all `SQLite` UI labels in the editor topbar pill (`HF Frame v0.15.0`), `health:updated` listener, default `<meta name="description">`, and `About HF Frame` modal.
7. **Remove Bottom Canvas Shortcut Hint (`canvas-viewport.ejs`, `editor.css`, `layout.css`):**
   - Structurally deleted `.canvas-bottom-hint` from markup and CSS while preserving Shift+Click, marquee, Arrow/Shift+Arrow nudging, and Space+Drag panning.
8. **Move `Import` into `HF Frame` Dropdown Menu (`topbar.ejs`, `editor.css`, `imageImporter.js`, `toolbar.js`):**
   - Removed the standalone `.topbar-import-btn` topbar button and its CSS rules while keeping `Import image...` in `#main-menu`, the hidden multi-file `<input data-image-import-input>`, canvas Drag & Drop, and Clipboard paste.
9. **Remove `Files` Link Next to `HF Frame` (`topbar.ejs`, `editor.css`, `toolbar.js`):**
   - Removed `<a class="topbar-back-link">Files</a>` and `.topbar-back-link` styles while preserving `Back to workspace files` inside `#main-menu` using `projectMeta.backToFilesUrl` (`?from=`-safe, autosave flushed prior to exit).

---

## 2. Files Added & Modified

- **Created:**
  - `apps/web/views/components/custom-dropdown.ejs`
  - `tests/stage18-5-ui-refinement.test.js`
  - `docs/stages/STAGE-18.5.md`
  - `docs/stages/STAGE-18.5-HANDOFF.md`
- **Modified:**
  - `apps/web/public/js/components/dropdown.js`
  - `apps/web/public/css/components/dropdowns.css`
  - `apps/web/views/partials/inspector/developer.ejs`
  - `apps/web/public/js/components/developerPanel.js`
  - `apps/web/public/css/developer-mode.css`
  - `apps/web/views/partials/bottom-toolbar.ejs`
  - `apps/web/views/partials/right-inspector.ejs`
  - `apps/web/public/js/editor/imageImporter.js`
  - `apps/web/views/components/share-dialog.ejs`
  - `apps/web/public/js/components/shareDialog.js`
  - `apps/web/public/js/core/modeController.js`
  - `apps/web/views/partials/topbar.ejs`
  - `apps/web/views/partials/canvas-viewport.ejs`
  - `apps/web/views/layouts/head.ejs`
  - `apps/web/public/css/editor.css`
  - `apps/web/public/css/layout.css`
  - `apps/web/public/js/core/autosave.js`
  - `apps/web/public/js/core/app.js`
  - `apps/web/public/js/components/toolbar.js`
  - `apps/server/src/services/workspaceService.js`
  - `apps/web/routes/webRoutes.js`
  - `apps/server/src/controllers/shareController.js`
  - `tests/stage10-5-files-autosave.test.js`
  - `tests/stage10-6-routing-identity.test.js`
  - `tests/stage10-6-2-refresh-preserve.test.js`
  - `tests/stage10-8-files-workspace.test.js`
  - `tests/stage10-10-multiselect-url-identity.test.js`
  - `tests/stage12-file-management.test.js`
  - `tests/stage14-8-image-import.test.js`
  - `docs/ROADMAP.md`
  - `docs/CHANGELOG.md`

---

## 3. Verification Summary

- **`npm test`:** **`315 / 315` PASS** across **`57`** test suites (`0` failed, `0` skipped, `85,092.13 ms`), including **`4 / 4` PASS** in `tests/stage18-5-ui-refinement.test.js` and **`7 / 7` PASS** in `tests/stage18-developer-mode.test.js`.
- **`compile_applet` & `lint_applet`:** Both succeeded (`237` JavaScript modules syntax-verified, `0` errors).
- **Database Integrity (`npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit`):** `healthy: true`, `4` migrations, `7` tables, `invalidCount: 0`, storage audit clean, zero schema/data changes to `storage/hf-studio.db`.
- **CSP Hygiene Audit:** All **62/62** `.ejs` templates contain zero inline `style="..."`, zero inline `on*=` attributes, and zero unguarded raw HTML `<%-` interpolations.
- **Browser Visual Verification Limitation:** No headless Chromium/Playwright binary (`NO_HEADLESS_BROWSER`) is installed in the container, so live DOM visual layout, computed floating coordinates, drag-resize smoothness, and focus ring visuals remain **pending manual visual verification** (see [`STAGE-18.5-HANDOFF.md`](./STAGE-18.5-HANDOFF.md)).
