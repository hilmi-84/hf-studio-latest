# Stage 05 — Selection Engine

- **Status**: `Ready for Review`
- **Previous Stage**: [Stage 04 — Canvas Engine](./STAGE-04-CANVAS-ENGINE.md) (`Approved`)
- **Next Stage**: Stage 06 — Layers Panel (`Planned`, **NOT started**)
- **Date**: 2026-12-27

## 1. Objective

Implement a modular, framework-agnostic **Selection Engine** (`packages/editor-core/src/`) integrated cleanly with the Document Engine (`@hf-fig/document-engine`), Canvas Engine (`@hf-fig/canvas-engine`), Canvas Selection Overlay, Left Navigation / Layers panel, Keyboard Nudge, and Right Inspector.

## 2. Architecture & Delivered Modules

All core Selection Engine modules are pure JavaScript ES Modules with **zero DOM, Canvas, Express, or EJS dependencies**:

| Module | Responsibility |
| :--- | :--- |
| `packages/editor-core/src/selection/transformMath.js` | Degree/radian conversions, angle normalization (`(-180, 180]` & `[0, 360)`), point rotation, OBB/AABB corners, rect/polygon/segment intersection, `MIN_NODE_SIZE = 4`, opposite-anchor resize math (`computeResizedLocalRect`). |
| `packages/editor-core/src/selection/selectionBounds.js` | Empty (`null`), single rotated OBB + world AABB, multi-selection combined AABB, external handle coordinates (`nw|n|ne|e|se|s|sw|w` + `rotate`), rotation-aware selection hit-check. |
| `packages/editor-core/src/selection/selectionState.js` | Defensive state model (`selectedNodeIds`, `primarySelectedNodeId`, `selectionBounds`, `selectionMode`, `isTransforming`), ID deduplication, missing/deleted/hidden/locked/cross-doc/cross-page filtering. |
| `packages/editor-core/src/selection/selectionOperations.js` | Pure single/multi/add/remove/toggle/clear/replace/reconcile ops, container descendant collector (`collectTransformTargetIds` avoiding double-move), `nudgeSelectedNodes`. |
| `packages/editor-core/src/selection/marqueeSelection.js` | Document-space normalized marquee box, **intersection policy** (rotation-aware), `Shift` additive merging, hidden/locked skipping, `FRAME.metadata.clipContent` awareness. |
| `packages/editor-core/src/selection/moveOperation.js` | Snapshot-based drag-to-move (`begin`/`update`/`commit`/`cancel`) with zero cumulative drift across zoom/pan and rigid container descendant translation. |
| `packages/editor-core/src/selection/resizeOperation.js` | 8-handle resize (`nw|n|ne|e|se|s|sw|w`), rotation-aware single-node resize pinning opposite world anchor, minimum size clamp (`4px`), proportional multi-selection AABB resize. |
| `packages/editor-core/src/selection/rotateOperation.js` | External rotation handle around single center or multi-selection group pivot, clockwise positive degree convention, optional `Shift` `15°` snapping, snapshot rollback. |
| `packages/editor-core/src/selection/selectionEngine.js` | Unified `createSelectionEngine({ documentEngine, documentId, canvasEngine })` controller with `onChange`, `selectAtDocumentPoint`/`selectAtViewportPoint`, marquee/move/resize/rotate/nudge APIs, and `cancelTransform()`. |
| `packages/editor-core/src/index.js` | Public API export (`EDITOR_CORE_INFO.stage = 'STAGE-05'`, `status = 'active'`). |

### UI & Workspace Integration

- **`apps/web/public/js/core/state.js`**: Instantiates `state.selectionEngine` as the single source of truth; `state.selectedLayerId` delegates strictly to `selectionEngine.getPrimarySelectedNodeId()` via getter/setter.
- **`apps/web/views/partials/canvas-viewport.ejs`**: Upgraded `.selection-overlay` with `[data-selection-members]`, 8 resize handles (`[data-resize-handle="nw|n|ne|e|se|s|sw|w"]`), rotation stem & handle (`[data-rotate-handle]`), size/angle readout badge (`[data-selection-size]`), and marquee box (`[data-marquee-box]`). Zero inline `style=` or `on*=`.
- **`apps/web/public/js/editor/selectionOverlay.js`**: Pure `createElement` DOM overlay synchronized with camera pan/zoom/rotation and selection mode.
- **`apps/web/public/js/editor/viewport.js`**: Pointer Events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `setPointerCapture`) handling click/Shift+click, non-collapsing drag on already-selected multi-selection, 8-handle resize, rotation handle drag (`Shift` snap), marquee drag, and Escape rollback.
- **`apps/web/public/js/core/keyboard.js`**: `Arrow` (`1` doc unit) and `Shift+Arrow` (`10` doc units) keyboard nudge; skips typing targets and empty selection; preserves existing tool shortcuts; `Escape` cancels active transform.
- **`apps/web/public/js/components/sidebar.js`**: Syncs `.is-selected` and `.is-primary-selected` states; `Shift+Click` toggles multi-selection; blocks selecting hidden/locked layers; preserves expand/collapse/visibility/lock and page switching (`handlePageChange()`).
- **`apps/web/public/js/components/inspector.js`**: Displays empty/default (`Page Properties`) for 0 selected, exact values for 1 selected, and shared values or `Mixed` (never misleading single values) for 2+ selected nodes. Indeterminate state on `Clip content` checkbox when mixed.
- **`apps/web/public/css/editor.css`**: Styles for primary/secondary Layers highlights, 8 directional resize cursors, circular rotation handle & stem, dashed multi-selection bounds, member outlines, and marquee rectangle.
- **Stage Identifier Updates**: Updated `STAGE-04` → `STAGE-05` in `workspaceService.js`, `webRoutes.js`, `index.ejs`, `toolbar.js`, and `tests/app-regression.test.js`.

## 3. Policies & Known Limitations

1. **Marquee Selection Policy**: Intersection-based in document coordinates (rotation-aware). Skips hidden and locked nodes; respects `FRAME.metadata.clipContent`.
2. **Container Descendant Policy**: Because Document Engine stores absolute page coordinates, `move` and `rotate` automatically collect unique unlocked descendants of selected containers once (no double-move). `resize` transforms only the explicitly selected nodes to avoid unrequested deformation of unselected nested children.
3. **Multi-Selection Resize Limitation**: Proportional axis-aligned bounding-box scaling scales node `position` and `size` without skew/shear (standard design-editor behavior).
4. **Undo/Redo Limitation**: Document Engine does not yet have Command History (**Stage 10**). Stage 05 supports in-gesture rollback (`pointercancel` / `Escape` / `cancelTransform()`) from initial pointer snapshots.
5. **No Stage 06+ Features**: No Layers drag-reorder/rename UI, no interactive shape/drawing creation, no full X/Y/W/H inspector editor (Stage 08), no Undo/Redo stack (Stage 10).
6. **Container Browser Limitation**: Automated headless browser testing (Playwright/Chromium) is unavailable in this environment (`NO_HEADLESS_BROWSER`). Manual visual review in browser is required before Stage 05 approval.

## 4. Verification Summary

- **`npm test`**: `24/24` passing *(initial Stage 05 verification; updated to `28/28` after Bug Fix & Stabilization below)*.
- **Database Integrity**: Zero schema changes or migrations; `./storage/hf-fig.db` and backup `./storage/figmi.db` untouched.

## 5. Bug Fix & Stabilization (`Ready for Review — Bug Fix & Stabilization Completed`)

Following live preview review of Stage 05, three bug groups were audited, reproduced from source code, fixed, and covered with regression tests without modifying the database schema, Document Engine data model, or `DEC-010` revised stacking order.

### Bug A — Frame Rotation & Descendant Transform Divergence
- **Symptoms**: Rotating a `FRAME` caused its children (and nested `FRAME`/`GROUP` hierarchies) to rotate or orbit incorrectly and diverge from selection outlines and hit-testing.
- **Root Causes**:
  1. **Double / N× rotation in `packages/canvas-engine/src/nodeRenderer.js`**: `renderNodeBranch()` kept each container's `ctx.translate/rotate` transform active while rendering children. Because HF Fig stores every node's `position` and `rotation` in absolute document coordinates (and `rotateOperation.js` already orbits/rotates descendants rigidly around the parent center), descendants received `2×` (or `3×+` for nested containers) rotation, diverging from `hitTest.js`, `marqueeSelection.js`, and `selectionOverlay.js`.
  2. **`Shift` snap bug for single containers in `packages/editor-core/src/selection/rotateOperation.js`**: Single `FRAME`/`GROUP` selections with children have `snapshots.length > 1`, so `Shift`-snapping snapped `deltaDeg` instead of the container's absolute rotation angle to `15°` steps.
  3. **Unrotated `clipContent` marquee check in `packages/editor-core/src/selection/marqueeSelection.js`**: Descendant clipping used the parent frame's unrotated axis-aligned box instead of its rotated OBB polygon and AABB guard.
- **Technical Fix**:
  - `nodeRenderer.js`: Extracted `applyNodeRotation(ctx, node, direction)`. Each node draws its own geometry inside an isolated `save()/restore()` with `+rotation`. If `FRAME.metadata.clipContent` is enabled and it has children, the clip path is applied while rotated (`+rotation`) so Canvas 2D locks the rotated clip polygon in device pixels, then `applyNodeRotation(ctx, node, -1)` restores the document-space CTM before traversing children (`DEC-010` revised: `length - 1 → 0`).
  - `rotateOperation.js`: Explicitly tracks `primaryNodeId` and `primaryRotation` so `!session.isMulti` snaps the selected container's absolute angle to `15°` increments.
  - `marqueeSelection.js`: Tracks rotated clipped frame polygons (`rectIntersectsPolygon`) alongside `getNodeAABB()` guards.

### Bug B — Context Menu Not Dismissing
- **Symptoms**: Right-click context menu stayed stuck open when clicking empty canvas, objects, or selection handles.
- **Root Causes**:
  1. `apps/web/public/js/components/contextMenu.js` listened only to `document.addEventListener('mousedown', ...)`. Because `viewport.js` calls `event.preventDefault()` on `pointerdown`, browsers suppress compatibility `mousedown` events per the W3C Pointer Events specification.
  2. `Escape` dismissal was only attached directly to `menuEl`, failing if focus moved elsewhere; `Tab` and window `blur`/`resize` did not close the menu.
- **Technical Fix**:
  - Replaced `mousedown` listener with capture-phase `document.addEventListener('pointerdown', ..., { capture: true })` (ignoring clicks where `menuEl.contains(event.target)`).
  - Added document-level `Escape` handler, `Tab` dismissal inside `menuEl`, right-click-outside dismissal, `window` `blur`/`resize` handlers, `Element`/`Node` target guards, and `state.openMenu` tracking.

### Bug C — Inconsistent Canvas Drag & Pointer Lifecycle
- **Symptoms**: Dragging felt erratic/unpredictable on rotated containers, Shift-clicks, context-menu dismissal transitions, and interrupted gestures.
- **Root Causes**:
  1. Visual/hit-test/overlay divergence on rotated containers from Bug A.
  2. `viewport.js` called `setPointerCapture()` unconditionally before confirming `startRotate()`/`startResize()` succeeded, didn't guard `event.ctrlKey` (macOS Ctrl+Click right-click), didn't cancel any stale gesture before starting a fresh one, started a bogus `pending-move` even when `Shift+Click` *deselected* a node, and lacked `lostpointercapture`/`window.blur` cleanup handlers.
  3. `pan.js` lacked `pointercancel`/`blur` reset handlers.
  4. `sidebar.js` re-ran full `syncLayersTree()` on every `move:update`/`resize:update`/`rotate:update` pointermove tick.
- **Technical Fix**:
  - Hardened `apps/web/public/js/editor/viewport.js` (`acquireCapture` deferred until gesture creation, `event.ctrlKey` guard, stale-gesture cleanup, skip `pending-move` on Shift-deselect, `lostpointercapture` & `window.blur` rollback with clean listener teardown).
  - Added `pointercancel` and `blur` cleanup in `apps/web/public/js/editor/pan.js`.
  - Skipped redundant full Layers DOM sync during `move:update`/`resize:update`/`rotate:update` ticks in `apps/web/public/js/components/sidebar.js`.

### Regression Tests & Verification Results
- **Added Tests**:
  - `tests/selection-engine.test.js`: True 2D affine-matrix spy Canvas renderer test verifying 3-level nested `FRAME` → `GROUP` → `FRAME` → `RECTANGLE`/`TEXT` rotation (exact `1×` transform, child pre-existing rotation preserved, rotated `clipContent`, `clipContent: false`, positive/negative rotation, `Shift`-snap on single Frame, move-after-rotate, `cancelRotate` rollback, `DEC-010` revised order & hit-test parity, rotated clipped marquee), plus zoom/pan (`50%`, `100%`, `200%` + pan) drag delta parity and child/parent/sibling isolation.
  - `tests/app-regression.test.js`: Executable mock-DOM integration test of `initContextMenu` (edge clamping, inside `pointerdown`, canvas `pointerdown` without `mousedown`, outside click, document `Escape`, `Tab`, action execution, right-click outside, `blur`/`resize`) plus source-contract assertions for `viewport.js`, `contextMenu.js`, and `nodeRenderer.js`.
- **`npm test`**: **PASS — `28/28` tests, `0` failures**.
- **`npm run build` / `compile_applet`**: **PASS** (`Build succeeded - the applet is compiled`).
- **`npm run lint` / `lint_applet`**: **PASS** (`Syntax verified for 77 JavaScript modules.`).
- **`npm run db:migrate`**: **PASS** (`SQLite 3.54.1`, `appliedMigrations: 1`, `tableCount: 3`, `documentCount: 0`).
- **Live Port `3000` Check**: **PASS** (`/`, `/api/health` `STAGE-05`, `/api/documents`, updated engine/UI modules all `200 OK`).
- **Remaining Limitations**: Undo/Redo Command History planned for **Stage 10** (Stage 05 provides in-gesture snapshot rollback only); multi-selection resize scales AABB proportionally without shear; headless browser automation unavailable in container (`NO_HEADLESS_BROWSER`) — manual live-preview sign-off still required before Stage 06.

