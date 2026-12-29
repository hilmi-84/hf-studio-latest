# STAGE 08 — Properties Panel (Right Inspector)

- **Stage ID**: `STAGE-08`
- **Status**: **`Approved`** *(approved prior to Stage 09 — Text Engine)*
- **Version**: `[0.9.3]`
- **Date**: `2026-12-27`
- **Active Runtime**: `Node.js v22.24.0` (`npm 10.9.9`, `better-sqlite3 13.2.0`; `Node.js v26.15.1 LTS` remains **PENDING RUNTIME MIGRATION**)
- **Database**: `./storage/hf-fig.db` (`SQLite 3.54.1`, `1` migration, `3` app tables, `0` documents — **zero schema changes**)

## 1. Objective
Upgrade the Right Inspector from mostly readonly text readouts into a live, interactive, accessible, Stage 10-ready Properties Panel allowing direct manipulation of selected canvas objects across:
- **Position**: live numeric `X`, `Y`, `R` (rotation in degrees) + `FRAME`-scoped `Clip` content checkbox.
- **Dimensions**: live numeric `W`, `H`, `Corner Radius` (`RECTANGLE`, `FRAME`, `SECTION`), and shared aspect-ratio lock toggle (`state.aspectRatioLocked`, affecting **both** Inspector `W`/`H` and all 8 Canvas resize handles).
- **Horizontal Scrubbing (All Numeric Properties)**: **ALL** 8 numeric inputs (`X`, `Y`, `R`, `W`, `H`, `Corner Radius`, `Opacity`, `Stroke Width`) scrub strictly **horizontally** (`ew-resize`, `deltaX = clientX - startClientX`; vertical `deltaY` ignored), `Shift` `5×`, full abort rollback.
- **Frame / Container Rotation**: Inspector `R` orbits unique unlocked descendants rigidly around the container's center pivot (exact parity with Canvas `rotateOperation.js`, zero double-rotation, snapshot rollback).
- **Appearance**: live `Opacity` (`0–100%` ↔ internal `0–1`, decimal-safe, strict parsing).
- **Fill**: preserved live color picker with `Mixed`, `None`, disabled, incompatible, and `Escape` rollback support.
- **Stroke**: upgraded from placeholder to live color picker, visibility toggle (`Show`), and editable numeric stroke width (`>= 0`).
- **Multi-Selection**: explicit `Mixed` state when selected nodes differ; editing applies to all compatible unlocked nodes while preserving selection and skipping incompatible/locked nodes.
- **Line & Arrow Preservation**: keeps Stage 07 endpoint editing and Stage 07 custom SVG cursor system 100% intact; synchronizes `metadata.points` from `metadata.normalizedPoints` when resizing `W`/`H`.

## 2. Audit Findings Prior to Implementation
1. `position.ejs` (`X`, `Y`, `R`), `dimensions.ejs` (`W`, `H`, `Radius`), and `stroke.ejs` (`Stroke`, `W`) were readonly placeholders (`<span>` only).
2. `opacityInput` in `inspector.js` coerced empty/invalid strings to `0` (`Number(val) || 0`), risking accidental invisible nodes.
3. `clip-content` checkbox was enabled for all node types instead of only `FRAME`.
4. `fill.ejs` contained a duplicate readonly `data-prop-field="opacity"` span while editable opacity lived in `appearance.ejs`.
5. `colorPicker.js` lacked `Mixed`, `None`, disabled, incompatible, and `Escape` rollback handling.
6. Container `X`/`Y` updates required descendant propagation (`collectTransformTargetIds`) because Document Engine stores absolute page coordinates (`DEC-008`, `DEC-011`).

## 3. Architecture & Files Changed
### Added
- `packages/editor-core/src/properties/propertyOperations.js` (pure ES Module, zero DOM/Canvas/Express dependencies; exported from `packages/editor-core/src/index.js`):
  - Capability matrix: `supportsProperty(node, prop)`.
  - Strict parsing & validation: `parseFiniteInput()`, `normalizeHexColor()`, `formatPropertyNumber()`, `clampPropertyValue()`.
  - Shared/Multi-selection readout: `getNodeProperty()`, `getSharedPropertyState()`.
  - Reversible snapshot transactions (Stage 10 Undo/Redo ready): `capturePropertySnapshot()`, `restorePropertySnapshot()`.
  - Scrubber helper: `computeScrubbedValue()`.
  - Safe mutation pipeline: `applyPropertyUpdate()` (container descendant translation without double-move, `LINE`/`Arrow` `normalizedPoints` → `points` sync, single-axis `0` allowed when `hypot >= 1`, `MIN_NODE_SIZE = 4` for box nodes, `(-180, 180]` rotation normalization, lock/compatibility skipping).
- `tests/properties-panel.test.js`: unit + mock-DOM `initInspector` integration tests.
- `docs/stages/STAGE-08-PROPERTIES-PANEL.md`.

### Modified
- `packages/editor-core/src/index.js`: exported `propertyOperations.js` helpers and updated `EDITOR_CORE_INFO.stage = 'STAGE-08'`.
- `apps/web/views/components/input.ejs`: accessible `<label for>`, `step`, `tooltip`, `disabled`, `autocomplete="off"`, and scrubbable `W`/`H` drag handle attributes (`data-scrub-handle`, `data-scrub-axis`).
- `apps/web/views/components/color-control.ejs`: `Mixed` placeholder, `className` forwarding, `autocomplete="off"`.
- `apps/web/views/partials/inspector/{position,dimensions,appearance,fill,stroke}.ejs` & `apps/web/views/partials/right-inspector.ejs`: upgraded to live interactive controls (removed duplicate readonly opacity from `fill.ejs`; kept `Constraints`, `Effects`, `Export`, `Prototype` clearly marked `Placeholder`). Zero inline `style=` or `on*=`.
- `apps/web/public/css/components/{inputs,color-picker}.css`: added `.is-scrubbable`, `.prop-scrub-x` (`ew-resize`), `.is-scrubbing`, `.is-mixed`, `.is-disabled`, `.is-incompatible`, `.prop-lock-ratio-btn`, `.stroke-controls-stack`, `.color-swatch-box.is-mixed`/`.is-none`, spinner removal, and narrow inspector `min-width: 0` overflow protection. *(Vertical `.prop-scrub-y` / `body.is-scrubbing-y` removed in `[0.9.1]`.)*
- `apps/web/public/js/components/colorPicker.js`: added `mixed`, `disabled`, `incompatible`, `None`, `preserveFocus`, and `Escape`/`Enter` handling.
- `apps/web/public/js/components/inspector.js`: full dependency-injected controller (`{ state, bus, propertyOps, getActivePage, getSelectedNodes }`, zero root-relative `/packages` imports matching `DEC-012`/`DEC-013`), live preview updates via `node:preview-updated` (no full Layers Panel rebuild), horizontal-only scrub drag across **all 8** numeric fields (`setPointerCapture`, `pointermove`, `pointerup`, `pointercancel`, `lostpointercapture`, `window.blur`, `Escape` rollback, `Shift` `5×`), `layer:toggle-lock` sync, and shared `state.aspectRatioLocked` toggle.
- `apps/web/public/js/core/app.js`: injects `propertyOps` (incl. `getNodeProperty`), `getActivePage`, and `getSelectedNodes` into `initInspector`.
- Stage identifiers synced to `STAGE-08` / `Stage 08`: `workspaceService.js`, `webRoutes.js`, `index.ejs`, `topbar.ejs`, `toolbar.js`, `tests/app-regression.test.js`.

## 4. Compatibility Matrix
| Property | Supported Node Types | Notes |
| :--- | :--- | :--- |
| `X`, `Y`, `W`, `H`, `R`, `Opacity` | `FRAME`, `SECTION`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE` (incl. Arrow), `TEXT` | Container `X`/`Y` moves unlocked descendants once |
| `Corner Radius` | `RECTANGLE`, `FRAME`, `SECTION` | Clamped to `>= 0` (render clamps to `min(w, h) / 2`) |
| `Clip Content` | `FRAME` | Disabled/dimmed on non-frames |
| `Fill` | `RECTANGLE`, `ELLIPSE`, `FRAME`, `SECTION`, `TEXT` | Disabled/dimmed on `LINE`/`GROUP` |
| `Stroke` (color, width, visibility) | `RECTANGLE`, `ELLIPSE`, `FRAME`, `SECTION`, `LINE` (incl. Arrow) | Disabled/dimmed on `GROUP`/`TEXT` |

## 5. Verification Results
- `npm test`: **`71/71` PASS (`0` failed, `4645.82ms`)**
- `compile_applet`: **PASS** (`Build succeeded - the applet is compiled`)
- `lint_applet`: **PASS** (`Syntax verified for 90 JavaScript modules.`)
- SQLite `PRAGMA integrity_check`: **`ok`** (`SQLite 3.54.1`, `1` migration, `3` tables, `0` documents — zero schema changes)
- Live HTTP check (port `3000`): **`10/10` `200 OK`** (`hasScrubCursor=true`, `inlineStyle=false`, `inlineOn=false`, `stage=STAGE-08`, `inspector.js` & `inputs.css` serving `wrapViewportX` / `is-scrubbing-virtual` / `domUnsubscribers`)
- Headless browser: **`NOT PERFORMED` (`NO_HEADLESS_BROWSER`)**

## 6. Known Issues & Next Step
- `Node.js v26.15.1 LTS` runtime migration remains pending due to read-only Google AI Studio container.
- Blend mode (`B`) and Stroke alignment (`Al`) remain readonly preview tags.
- `Constraints`, `Effects`, `Export`, and `Prototype` remain `Placeholder` sections.
- **Next Step**: Await explicit user approval of **`STAGE 08 — READY FOR REVIEW`** before starting **Stage 09 — Text Engine**.

## 7. Stage 08 Bug Fix & Refinement (`[0.9.1]`, 2026-12-27)
1. **BUG A — All Numeric Scrubbing Horizontal Only**: Enabled horizontal `data-scrub-axis="x"` (`ew-resize`) across all 8 numeric inputs (`x`, `y`, `rotation`, `w`, `h`, `corner-radius`, `opacity`, `stroke-width` with `0.5` sensitivity for fine stroke tuning). Removed `prop-scrub-y`, `body.is-scrubbing-y`, and vertical `clientY` branching. Fixed mixed scrub initialization via injected `propertyOps.getNodeProperty`. Vertical drag (`deltaY`) has zero effect.
2. **BUG B — Shared Aspect Ratio Lock on Canvas Resize**: Moved ratio-lock state to shared `state.aspectRatioLocked` (`state.js`), wired `inspector.js` ↔ `viewport.js` ↔ `selectionEngine.js` ↔ `resizeOperation.js`. Added `computeAspectLockedLocalRect()` covering all 8 handles (`nw`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`), rotated single nodes, multi-selection AABB, and ratio-preserving `minSize` clamping while keeping opposite anchors pinned. Line/Arrow endpoint editing remains untouched.
3. **BUG C — Rigid Container Rotation from Inspector**: Updated `prop === 'rotation'` in `propertyOperations.js` to orbit unique unlocked descendants of `FRAME`, `SECTION`, and `GROUP` around the container's snapshot center pivot using `collectTransformTargetIds` and `rotatePointAround` (exact parity with Canvas `rotateOperation.js`), with order-independent ancestor deduplication (`rootEditableTargets`) preventing double-rotation when parent and child are both selected. Emits `node:preview-updated` for container + descendants and rolls back cleanly via snapshot.

## 8. Stage 08.1 — Continuous Numeric Scrubbing (`[0.9.2]`, 2026-12-27)
1. **Root Cause Removed**: `[0.9.1]` calculated `Number(event.clientX ?? 0) - activeScrub.startClientX` under standard `setPointerCapture`, which stops changing once the physical cursor reaches the left (`0`) or right viewport/screen edge.
2. **Primary Mechanism (Pointer Lock API + `movementX`)**: In `apps/web/public/js/components/inspector.js`, `pointerdown` on any of the 8 numeric scrub handles requests Pointer Lock (`scrubEl.requestPointerLock()`) and tracks `lockState: 'pending' | 'locked' | 'fallback'`. While locked (`pointerLockElement === scrubEl`), `document` `mousemove` accumulates strictly horizontal `event.movementX` continuously without bound (`clientX` and `movementY` are ignored; `pointermove` returns early to prevent double-counting). Preserves `strokeWidth` (`0.5`) vs `1` sensitivities, `Shift` `5×` step weighting, and `Escape` rollback.
3. **Full Lock Lifecycle & Browser-Swallowed `Escape`**: Releases lock cleanly on `pointerup`, `mouseup`, `Escape` (both via `window` `keydown` capture and via external `pointerlockchange` dropping `pointerLockElement` when browsers intercept `Escape` directly), `pointercancel`, `window.blur`, `document.visibilitychange`, workspace/page events (`workspace:layout-changed`, `workspace:toggle-collapse`, `page:changed`, `overlay:close-all`), and `destroy()`. Fast-clicks where async `requestPointerLock()` resolves after `pointerup` immediately call `exitPointerLock()` so the cursor is never trapped.
4. **Automatic Fallback (`setPointerCapture`)**: If `requestPointerLock` is unsupported, disabled, rejects, throws, or emits `pointerlockerror` (such as strict iframe sandboxes without `allow-pointer-lock`), scrubbing transitions automatically to incremental horizontal `clientX` via `setPointerCapture` (bounded by screen edges in fallback mode; no programmatic pointer warping APIs are ever used).

## 9. Stage 08.2 — Visible Cursor Edge Wrapping (`[0.9.3]`, 2026-12-27)
1. **Browser Limitation Evaluated (`Native vs Virtual Cursor`)**: Web browsers and iframe sandboxes provide zero standard API to warp/move the physical OS cursor (`SetCursorPos` equivalents do not exist). Because `requestPointerLock()` hides the OS cursor while providing unbounded relative `movementX`, `[0.9.2]` left no visible cursor on screen during scrubbing.
2. **Visible Virtual Cursor (`scrub-cursor.ejs` + `inputs.css` + `inspector.js`)**: Added a fixed, zero-layout, `pointer-events: none !important` `24×24` horizontal resize SVG virtual cursor (`#hf-fig-scrub-cursor[data-scrub-cursor]`, hotspot `(12, 12)` matching `cursorSystem.js`). When Pointer Lock activates (`lockState === 'locked'`), `body.is-scrubbing-virtual` (`cursor: none !important`) ensures native and virtual cursors **never** display simultaneously, while the virtual cursor renders cleanly without CSS transition flicker.
3. **Viewport Edge Wrapping Without Value Jump**: `wrapViewportX(virtualX + movementX, viewportWidth)` wraps seamlessly across `[0, viewportWidth)` (`right -> left` and `left -> right`, including multi-screen drags). Numeric updates strictly consume `movementX` once (ignoring visual wrap resets and vertical `movementY`) across all 8 properties (`X`, `Y`, `R`, `W`, `H`, `Corner Radius`, `Opacity`, `Stroke Width`).
4. **Full Listener & Cursor Cleanup**: Added `domUnsubscribers` tracking to `initInspector()` so `destroy()` removes all element-level `scrubEl`/`inputEl`/`aspectLockBtn` listeners alongside `window`/`document`/`bus` listeners and hides `#hf-fig-scrub-cursor`. When Pointer Lock falls back (`lockState === 'fallback'`), the virtual cursor stays hidden (`is-scrubbing-x` native cursor only).

