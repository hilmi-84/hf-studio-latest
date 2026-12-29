# STAGE 15 — HF FRAME PROTOTYPING, EXPORT & SHARING SYSTEM

> **Status:** `Stage 15 — Implementation Complete — Manual Visual Verification Pending`  
> **Version target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Dependencies:** Stages 14.3–14.7 (`Approved`)  
> **Next Stage:** Stage 16 — Performance & Optimization (`Planned — Not Started`)  
> **Automated Tests:** **`252/252` PASS** (`npm test`, `0` fail, `0` cancelled, `0` skipped, `33884.206759ms`, including `9/9` `tests/stage15-proto-export-share.test.js` & `7/7` `tests/stage15-prototype-system.test.js`)  
> **Lint / Build / DB / Browser:** `compile_applet` PASS, `lint_applet` PASS (`203` JS modules), `npm run db:check` `healthy: true` (`storage/hf-studio.db`, `4` migrations, `7` tables), `npx drizzle-kit check` PASS (`Everything's fine`), Headless Chromium automated verification PASS *(manual owner visual verification still pending)*

---

## 1. Scope & Objectives

Stage 15 adds three integrated capabilities directly inside **HF Frame** (without creating separate apps, modifying completed Stages 14.3–14.7 workspace/search surfaces, or starting Stage 16+):

1. **Interactive Prototyping** — Design vs Prototype modes, integrated visual SVG Prototype Connection Map, configurable triggers/actions/transitions, multiple flows, isolated fullscreen Prototype Preview, and standalone `/share/proto/:uuid` Prototype Player.
2. **Design Export** — Export selected Frames, selected Layers/multi-selections, or complete Pages in `PNG`, `JPEG`, `SVG`, or `PDF` with scale, custom dimensions, background/transparency, multi-config management, and safe filenames.
3. **Document Sharing** — Share modal dialog inside the editor with `Private` / `Anyone with the link` visibility, `View` / `Edit` access levels, public guest viewing, authenticated-only editing under the closed account system, and owner-only sharing controls.

---

## 2. Architecture & Zero-Migration Persistence

All Stage 15 state reuses existing normalized SQLite columns — **zero new Drizzle database migrations** (`appliedMigrationCount: 4`):

| Feature | Storage Location | Authority / Safety |
| :--- | :--- | :--- |
| Prototype Flows | `documents.metadata_json.prototype.flows` | Saved via Document Engine + Undo/Redo (`PROTOTYPE_CHANGE` / `UPDATE_DOCUMENT`) |
| Element Interactions | `node.metadata.interactions` (inside `pages.nodes_json`) | Validated, normalized, & deduplicated in `@hf-fig/editor-core` |
| Export Configurations | `node.metadata.exports` / `page.metadata.exports` | Persisted per node or page |
| Sharing Settings | `documents.metadata_json._share` | **Server-authoritative only** — stripped by `stripInternalDocumentMetadata()` and preserved across autosave in `projectService.saveProjectDocument()` so clients cannot spoof access; duplicated projects automatically reset to `private` |

### Key Files Added / Updated
- **Pure Core (`packages/document-engine/src/`, `packages/canvas-engine/src/`, `packages/editor-core/src/`)**:
  - `packages/document-engine/src/engine.js` — `updateDocument` metadata key deletion via `undefined`; `duplicateNode` strips `interactions` on cloned nodes/descendants unless `{ preserveInteractions: true }`.
  - `packages/editor-core/src/history/{historyConstants,historySnapshots,historyCommand,historyIntegration}.js` — `UPDATE_DOCUMENT` & `PROTOTYPE_CHANGE` document/node history commands (`createDocumentPatchCommand`, `recordDocumentPatchIfChanged`).
  - `packages/editor-core/src/prototype/prototypeOperations.js` — interaction/flow CRUD, `setNodeInteractions` explicit `undefined` deletion when last interaction is removed, 7-position `normalizeOverlayPosition`, incompatible action `destinationId` cleanup, duplicate prevention, sibling fanning (`siblingIndex`/`siblingCount`/`isSelfLoop`), `computeConnectionCurve`, `cleanupDanglingPrototypeReferences`, and `resolvePreviewFlows`.
  - `packages/editor-core/src/components/componentOperations.js` — atomic Phase 2.5 dangling interaction/flow cleanup inside `deleteLayersSafely` with single-command Undo restoration.
  - `packages/editor-core/src/export/exportOperations.js` — target resolution (`kind: 'node' | 'selection' | 'page'`), scale/dimension math, safe filenames, SVG XML serialization/escaping, transparency/background handling.
  - `packages/canvas-engine/src/hitTest.js` — branch-scoped `{ branches }` option in `hitTestPage` preventing adjacent frames from stealing prototype pointer hits.
  - `packages/editor-core/src/index.js` — re-exports Stage 15 prototype, export, and document history APIs.
- **Server (`apps/server/src/`)**:
  - `services/shareService.js`, `services/thumbnailService.js`, `services/projectService.js`, `controllers/shareController.js`, `controllers/exportController.js`, `routes/apiRoutes.js`, `app.js`.
- **Web Routes, Templates, CSS & Client JS (`apps/web/`)**:
  - `routes/webRoutes.js` — canonical editor `/files/frame/:documentId`, shared viewer `/share/frame/:documentId` & `/share/view/frame/:documentId`, standalone prototype player `/share/proto/:documentId`.
  - `views/partials/{svg-sprite,topbar,right-inspector,canvas-viewport}.ejs`, `views/partials/inspector/{prototype,export}.ejs`, `views/components/{share-dialog,prototype-preview}.ejs`, `views/pages/{index,share-view,prototype-player}.ejs`.
  - `public/css/editor.css` — UI3 dark-neutral styles for Prototype Connection Map (`default`, `.is-hovered`, `.is-selected`, `.is-invalid`, `.is-draft`, `.proto-noodle-dest`, `.proto-drop-ring`), Inspector cards, Export, Preview, Player, and Share dialog (strict CSP).
  - `public/js/core/{state,autosave,thumbnailGenerator,keyboard,shareUrls,app}.js`, `public/js/editor/{imageCache,viewport,prototypeOverlay,prototypePreview}.js`, `public/js/components/{inspector,toolbar,prototypePanel,exportPanel,shareDialog}.js`, `public/js/pages/{shareView,prototypePlayer}.js`.

### 2.1 Root-Cause Stabilization Fixes
1. **Last Interaction Un-deletable Bug (`prototypeOperations.js`)**: `setNodeInteractions()` previously used `delete nextMetadata.interactions`, which `engine.updateNode()`'s shallow merge ignored so deleted interactions stayed alive across renders and saves. Fixed by setting `nextMetadata.interactions = undefined`.
2. **Inspector Card Selection & Blur-Before-Click Race (`prototypePanel.js`)**: Previously rebuilt the entire `interactionsListEl` synchronously on every change and selection event, detaching Delete buttons between `mousedown` and `click` when an `<input>` lost focus, and destroying open selects. Fixed with in-place `.is-selected` toggling, `mousedown` `preventDefault()` on icon buttons, inline vs structural edit separation, scoped `.proto-interaction-card[data-interaction-id]` selection sync, and full History (`PROTOTYPE_CHANGE`) integration.
3. **Canvas Connection Map & Keyboard Ownership (`prototypeOverlay.js`, `keyboard.js`, `state.js`)**: Added pointer hover states, fanned multi-edge + self-loop Bezier curves, selected destination retarget handles (`.proto-noodle-dest`), full pointer-capture lifecycle (`lostpointercapture`, `window.blur`, `Escape`, mode/page/structure cancel), `selectedConnectionSource` tracking so `Delete`/`Backspace` deletes the selected noodle without deleting the enclosing Frame, and duplicate Frame interaction stripping.
4. **Preview Hit-Test & Player Schema Alignment (`prototypePreview.js`, `prototypePlayer.js`, `shareUrls.js`, `hitTest.js`)**: Fixed inverted `hitTestPage` arguments in `prototypePreview.js` (isolated to active frame branch via `{ branches: [branch] }`), aligned `prototypePlayer.js` `executeInteraction` to the flat interaction schema (`action`, `destinationId`, `externalUrl`, `overlayPosition`, `closeOnOutsideClick`), fixed `resolvePresentContext` to read `doc.metadata.prototype.flows` and `selectionEngine.getSelectedNodeIds()`, and added `suppressNextClick` after `on_drag` triggers.

---

## 3. Capabilities & Honest Limitations

### Interactive Prototyping
- **Modes**: Clean Design / Prototype tab switch inside the right inspector (`activeEditorMode`), preserving canvas, Pages, Layers, and selection state.
- **Visual Connection Map**: SVG Bezier curves with directional arrowheads, parallel edge fanning & self-loops, hover highlight, selected connection + destination retarget handle, drag-to-connect `+` handle on Frames/Layers, camera zoom/pan sync, automatic geometry updates, and atomic cleanup with Undo restoration on Frame deletion.
- **Supported Triggers**: `on_click`, `on_drag`, `while_hovering`, `while_pressing`.
- **Supported Actions**: `navigate_to`, `open_overlay` (all 7 positions + close on outside click), `close_overlay`, `back` (reversed transition), `scroll_to` (same page non-frame targets), `open_external_link` (strict `http:`/`https:`/`mailto:` protocol allowlist).
- **Supported Transitions**: `instant`, `dissolve`, `move_in`, `move_out`, `push`, `slide_in`, `slide_out` (with direction and duration).
- **Flows & Preview/Player**: Multiple named flows with canvas badges, inline preview (`prototypePreview.js`) and standalone `/share/proto/:uuid` player (`prototypePlayer.js`) with Desktop / Tablet / Mobile viewport presets, `Escape`/back shortcuts, and flow switching.
- **Honest Limitations**:
  - **Smart Animate** is intentionally **omitted** (not implemented).
  - **Keyboard / Gamepad triggers** are **not implemented**.

### Design Export
- **Targets**: Selected Frame (`FRAME` selection in Right Inspector), selected Layer / multi-selection, or complete Page.
- **Formats**: `PNG`, `JPEG`, `SVG`, `PDF`.
- **Settings**: Scale presets (`1x`, `2x`, `3x`) and custom clamped scale (`0.25–4`), custom dimensions, transparency / solid background color, multiple export configurations (add/remove), sanitized download filenames.
- **Honest Limitations**:
  - **PDF export** generates a valid **PDF 1.4** document wrapping the rendered raster JPEG image rather than native vector PDF text/path primitives.

### Document Sharing
- **Canonical Routes**:
  - Owner Editor: `/files/frame/:documentId`
  - Shared Frame / View: `/share/frame/:documentId` & `/share/view/frame/:documentId`
  - Shared Edit: `/share/edit/frame/:documentId`
  - Standalone Prototype Player: `/share/proto/:documentId`
- **Access Matrix**:

| Visibility | Access Level | Guest (Unauthenticated) | Authenticated Non-Owner | Owner |
| :--- | :--- | :--- | :--- | :--- |
| `private` | `view` / `edit` | `404` / Denied | `404` / Denied | Full owner editor + share settings |
| `link` | `view` | Read-only viewer (+ Prototype player + export) | Read-only viewer (+ Prototype player + export) | Full owner editor + share settings |
| `link` | `edit` | Read-only viewer + `Sign in to edit` CTA (`/login?next=%2Fshare%2Fedit%2Fframe%2F:uuid`) | Collaborative editor save via `/api/share/frame/:uuid/document` (requires eligible active account with password changed) | Full owner editor + share settings |

- **Closed Account System**: No public sign-up/registration routes (`/register` and `/signup` return `404`). Only admin-provisioned eligible accounts (`status !== 'disabled' && !mustChangePassword`) can edit `link` + `edit` documents.
- **Honest Limitations**:
  - Sharing supports persistent load/save editing (not real-time multiplayer cursors or live CRDT presence).

---

## 4. Security Safeguards
- Server-authoritative `_share` metadata prevented from client autosave spoofing; clones reset to `private`.
- Closed-account authentication enforced; guests can only view `link` documents and never mutate data or change sharing settings.
- Owner-only sharing dialog and `GET/PUT /api/projects/:slug/share` endpoints.
- Strict CSP (`zero` inline `style=`, `zero` inline `on*=`, `zero` executable inline `<script>`), `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` on sensitive/share responses.
- CSRF/Origin checks active across state-changing requests (including guest-safe CSRF for `POST /api/share/frame/:documentId/export`).
- PNG/JPEG magic-byte validation, XML escaping in SVG exports, `Content-Disposition: attachment` download headers, and sanitized filenames.
- Safe DOM rendering (`createElement`, `createElementNS`, `textContent`) and URL protocol allowlist (`http:`, `https:`, `mailto:`) for external prototype links.

---

## 5. Verification Summary
- `node --test tests/stage15-prototype-system.test.js`: **`6/6` PASS** (`1540.78451ms` — interaction persistence/last-delete/duplicate-strip, parallel fanning/self-loops/atomic delete Undo, mock-DOM panel blur-safe delete & selection/inline-edit DOM preservation, Connection Map drag/retarget/hover/cancel/keyboard Delete ownership, preview/player flat-schema execution + branch hit-testing, and SQLite server persistence round-trip).
- `node --test tests/stage15-proto-export-share.test.js`: **`7/7` PASS** (`2066.646099ms`).
- `npm test`: **`249/249` PASS** (`0` fail, `0` cancelled, `0` skipped, `32660.842139ms`).
- `compile_applet`: PASS (`Build succeeded - the applet is compiled`).
- `lint_applet`: PASS (`Syntax verified for 203 JavaScript modules.`).
- `npm run db:check`: `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `appliedMigrationCount: 4`, `tableCount: 7`, `0` invalid JSON).
- `npx drizzle-kit check`: `Everything's fine`.

### 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization
*(Milestone `15.8` · Date: `2026-12-28` · Status: **`Implementation Complete — Manual Visual Verification Pending`** · Full report: [Stage 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization](STAGE-15.8.md))*

- **Original Bug**: In Prototype Mode, Prototype Connection Handles were not visible on the HF Frame canvas, preventing users from starting drag-to-connect workflows between Frames.
- **Technical Root Cause**: `<svg class="canvas-prototype-overlay" data-prototype-overlay aria-hidden="true" hidden></svg>` in `apps/web/views/partials/canvas-viewport.ejs` is an `SVGSVGElement`. The previous implementation in `apps/web/public/js/editor/prototypeOverlay.js` toggled visibility via `svgEl.hidden = !active`. Because `SVGElement` does not reflect the HTML `hidden` property to its DOM attribute, the `hidden` attribute remained present on the SVG and global CSS rule `[hidden] { display: none !important; }` (plus `.canvas-prototype-overlay[hidden] { display: none; }`) kept the entire overlay permanently hidden at `display: none` (`0×0` bounding rect).
- **SVG Visibility Correction (`prototypeOverlay.js`)**: Added `setHidden(el, shouldHide)` that toggles the DOM `hidden` attribute (`setAttribute('hidden', '')` / `removeAttribute('hidden')`), synchronizes `aria-hidden` (`'true'` / `'false'`), and mirrors the `.hidden` property for both real `SVGSVGElement` instances and mock DOM tests. Both `svgEl` and `badgesEl` now stay visible in Prototype Mode (when preview is closed) and hidden in Design Mode (clearing SVG children and hover state).
- **Viewport Synchronization (`prototypeOverlay.js`)**: Synchronized SVG `viewBox="0 0 ${vp.width} ${vp.height}"` against `state.canvasEngine?.getViewport?.()` during render, ensuring exact 1:1 coordinate alignment with the canvas viewport across zoom, pan, layout resize, Frame movement, and Frame resizing.
- **Connection Handle Positioning (`prototypeOverlay.js`)**: Adjusted the horizontal handle center offset from `+12px` to `+16px` (`handleVp.x + 16`) so the `r="8"` handle sits cleanly to the right of the east resize handle without overlap, preserving normal Frame resizing.
- **Hover and Selection Improvements (`prototypeOverlay.js`, `editor.css`)**: Added Frame hover tracking (`hoveredFrameId` via `viewportEl` `pointermove` / `pointerleave` with in-place `.is-hovered` toggling to avoid DOM churn), `.is-selected` and `.is-hovered` handle styling with contrast drop-shadows against the dark canvas, and on-demand handle display for hovered Frames even on Pages containing more than 24 Frames. Read-only hiding rules under `.hf-fig-app.is-read-only` remain intact.
- **Drag-to-Connect Stabilization (`prototypeOverlay.js`)**: Preserved and verified temporary draft Bezier preview (`.proto-noodle-path.is-draft`), destination drop-ring feedback (`.proto-drop-ring`), valid drop creation, safe cancellation on `Escape` and invalid destinations (empty canvas / self-drop), pointer capture release and temporary state cleanup (`hoveredFrameId`, `hoveredInteractionId`, `dragSession`), and live tracking across Frame movement, resizing, zoom, and pan.
- **Automated Regression Tests (`tests/stage15-prototype-system.test.js`)**: Expanded the suite from `6/6` to **`7/7` PASS** (`1823.368847ms`) by adding explicit checks mirroring `canvas-viewport.ejs` starting with the `hidden` attribute set:
  1. SVG `hidden` attribute removal on Prototype Mode activation and restoration on Design Mode.
  2. SVG `viewBox` synchronization with viewport dimensions.
  3. Handle coordinate accuracy during zoom and pan.
  4. Handle tracking during Frame movement.
  5. Handle tracking during Frame resizing.
  6. Selection state updates, hidden Frame hiding, and deleted Frame cleanup.
  7. Frame hover affordance with in-place state updates and `pointerleave` cleanup.
  8. Hover-to-reveal handle usability on Pages containing more than 24 Frames.
  9. Safe drag cancellation on `Escape`, empty-canvas drop, and self-drop without creating interactions.
  10. Prototype and Design Mode visibility switching plus zero duplicate handles on repeated renders.
- **Automated Browser Verification (Headless Chromium via Playwright)**: Verified live against an isolated Express + SQLite server with zero console errors, zero page errors, and zero HTTP `>= 400` responses:
  - Connection handle is visibly rendered (`16×16` blue circle with white stroke & `+` glyph) inside `viewBox` matching the viewport rect pixel-for-pixel (`898×860`).
  - `document.elementFromPoint(cx, cy)` hits `.proto-connect-handle` directly (unblocked by overlays), and east resize handle remains unblocked and clears the connection handle.
  - Drag-to-connect creates a connection, renders draft Bezier and destination drop-ring feedback, and exposes the retarget handle and inspector card on completion.
  - `Escape` and invalid empty-canvas drops cancel safely with zero created connections.
  - Handle follows Frame movement (`+60px` drag), Frame resizing (`+40px` east handle drag), zoom, and wheel pan.
  - Switching back to Design Mode restores the `hidden` attribute, sets `display: none`, and clears handles.
- **Verification Results (Milestone 15.8)**:
  - Automated tests (`npm test`): **`250/250` PASS** (`0` fail, `0` cancelled, `0` skipped, `33667.237278ms`).
  - `tests/stage15-prototype-system.test.js`: **`7/7` PASS**.
  - Database integrity (`npm run db:check`): **PASS** (`healthy: true`, `SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`).
  - Production build (`compile_applet`): **PASS** (`Build succeeded - the applet is compiled`).
  - JavaScript syntax lint (`lint_applet`): **PASS** (`203` JavaScript modules verified).
  - Headless Chromium verification: **PASS**.
- **Files Modified in Stage 15.8**:
  - `apps/web/public/js/editor/prototypeOverlay.js`
  - `apps/web/public/css/editor.css`
  - `tests/stage15-prototype-system.test.js`
- **Important Note**: Headless Chromium verification is **automated browser verification**, not owner-performed manual visual approval. Both **Stage 15** and **Stage 15.8** remain **`Implementation Complete — Manual Visual Verification Pending`**.

### 15.9 — Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement
*(Milestone `15.9` · Date: `2026-12-28` · Status: **`Implementation Complete — Manual Visual Verification Pending`** · Full report: [Stage 15.9 — Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement](STAGE-15.9.md))*

- **Per-Frame Prototype Flows (`prototypePanel.js`, `prototype.ejs`, `editor.css`)**:
  - **Empty Selection (`!selectedNode`)**: Displays **`Flows`** with a compact clickable list of all document flows (`.proto-flow-list-item`) that triggers `search:navigate` + Frame selection on click, while hiding `+`/`−`, the `Interaction` divider & section (`setElHidden`), and `Preferences`.
  - **Frame / Child Layer Selected**: Displays **`Flow starting point`** scoped exclusively to the enclosing top-level Frame (`findEnclosingTopLevelFrame`), toggling `+` vs `−`, keeping `.proto-flows-list:empty` clean with zero placeholder text when no flow exists on that Frame, and revealing `Interaction` (plus equal-width `.proto-flow-row` flex inputs and custom `<select>` styling).
- **Per-Frame Scroll Overflow Preferences (`prototypeOperations.js`, `prototypePanel.js`, `prototypePreview.js`, `prototypePlayer.js`)**:
  - Added **Preferences → Scroll overflow** (`No scrolling`, `Horizontal`, `Vertical`, `Both directions`) exclusively for selected `FRAME` nodes (hidden on empty selection or non-`FRAME` layers), persisted via `node.metadata.prototypeScroll` (unset with `undefined` when `'none'`) and recorded in History (`PROTOTYPE_CHANGE`).
  - Implemented recursive `computeFrameScrollBounds(engine, frame)` over `node.childIds` and `{ passive: false }` wheel scrolling clamped to `[0, maxX]` / `[0, maxY]` with pointer coordinate sync across Prototype Preview (`prototypePreview.js`) and standalone Prototype Player (`/share/proto/:uuid`, `prototypePlayer.js`).
- **One Frame — One Flow Rule & Flow Replacement (`prototypeOperations.js`, `prototypePanel.js`)**:
  - Enforced strict **1 flow per Frame** across `getDocumentFlows()` (last-wins deduplication by `startFrameId`), `createPrototypeFlow()`, and `updatePrototypeFlow({ startFrameId })` (replacing existing flows on the target Frame, returning `replacedFlows`, pruning `openFlowDescriptionIds`, keeping `flow-start-edit` panel updates active, and restoring atomically on single-step Undo/Redo).
- **Verification Results (Milestone 15.9)**:
  - `node --test tests/stage15-proto-export-share.test.js`: **`9/9` PASS** (`2903.627535ms` — incl. scroll preferences/bounds/player wiring + 1-flow-per-frame overwrite tests).
  - `node --test tests/stage15-prototype-system.test.js`: **`7/7` PASS** (`1722.298979ms`).
  - Full `npm test`: **`252/252` PASS** (`0` fail, `0` cancelled, `0` skipped, `33884.206759ms`).
  - `npm run db:check` (`healthy: true`, `4` migrations, `7` tables, `0` invalid JSON), `npx drizzle-kit check` (`Everything's fine`), `lint_applet` (`203` JS modules), `compile_applet` (`Build succeeded`), and automated Playwright headless Chromium verification (`Flows`/custom dropdown/standalone Player real wheel scrolling/1-flow replacement/Undo-Redo, `0` console/page/HTTP `>=400` errors). Owner manual visual verification remains **pending**.

### Manual Visual Verification Checklist (Pending Owner Approval)
1. Switch between Design and Prototype modes; verify right inspector and tool preservation.
2. Drag a connection noodle between two Frames, hover/click/retarget the Bezier noodle, delete the connection via `Delete` (leaving Frames intact), and delete a destination Frame to confirm safe cleanup + Undo restoration.
3. Click configured interactions repeatedly, switch triggers/actions/transitions inline, and delete the last interaction cleanly; save, reload editor, and confirm state persistence.
4. Create multiple flows, click Play (both modal preview and standalone `/share/proto/:uuid`), test transitions, overlays, scroll-to, drag triggers, Back, and Desktop/Tablet/Mobile presets, and press Escape to exit.
5. Export a Frame, selection, and Page in PNG, JPEG, SVG, and PDF; verify scale, custom dimensions, background/transparency, and downloaded file contents.
6. Open Share dialog as owner, toggle Private / Anyone with the link and View / Edit, test guest view-only, `Sign in to edit` CTA, and second authenticated account edit/save.

---

## 6. Milestone History

| Milestone | Date | Status | Document |
| :--- | :--- | :--- | :--- |
| `15` | `2026-12-28` | `Implementation Complete — Manual Visual Verification Pending` | [Stage 15 — HF Frame Prototyping, Export & Sharing System](STAGE-15.md) |
| `15.8` | `2026-12-28` | `Implementation Complete — Manual Visual Verification Pending` | [Stage 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization](STAGE-15.8.md) |
| `15.9` | `2026-12-28` | `Implementation Complete — Manual Visual Verification Pending` | [Stage 15.9 — Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement](STAGE-15.9.md) |


