# Stage 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization

> **Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Parent Stage:** [Stage 15 — HF Frame Prototyping, Export & Sharing System](STAGE-15.md) (`Implementation Complete — Manual Visual Verification Pending`)  
> **Milestone:** `15.8`  
> **Project / Product:** HF Studio / HF Frame  
> **Version Target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Next Stage:** Stage 16 — Performance & Optimization (`Planned — Not Started`)  
> **Automated Tests:** **`250/250` PASS** (`npm test`, `0` fail, `0` cancelled, `0` skipped, `33667.237278ms`, including `7/7` `tests/stage15-prototype-system.test.js`)  
> **Build / Lint / DB / Browser:** `compile_applet` PASS, `lint_applet` PASS (`203` JS modules), `npm run db:check` `healthy: true` (`storage/hf-studio.db`, `4` migrations, `7` tables), Automated Headless Chromium Verification PASS *(owner-performed manual visual verification pending)*

---

## 1. Overview and Status

Milestone **15.8** stabilizes the **Prototype Connection Handle** rendering and **SVG Connection Map** overlay inside **HF Frame**.

Previously, activating Prototype Mode did not reveal connection handles on the visible canvas, preventing users from creating Frame-to-Frame interactions via the intended drag-to-connect workflow. This milestone fixes the underlying SVG visibility bug, synchronizes SVG viewport coordinate mapping, repositions handles to clear the east resize handle, enhances hover and selection contrast, ensures hover-to-reveal handles remain usable on Pages with more than `24` Frames, and adds full automated regression and headless Chromium verification coverage.

- **Stage 15.8 Status:** **`Implementation Complete — Manual Visual Verification Pending`**
- **Parent Stage 15 Status:** **`Implementation Complete — Manual Visual Verification Pending`** *(not `Approved`)*
- **Stage 16 Status:** **Performance & Optimization — `Planned — Not Started`**

---

## 2. Parent Stage 15

Stage 15.8 belongs exclusively under **[Stage 15 — HF Frame Prototyping, Export & Sharing System](STAGE-15.md)**.

- Preserves all completed Stage 15 features (Design/Prototype mode switching, SVG Connection Map, triggers/actions/transitions without Smart Animate, multi-flow fullscreen Preview & standalone `/share/proto/:uuid` Player, `PNG`/`JPEG`/`SVG`/`PDF` export, and owner-controlled sharing under the closed account system).
- Introduces **zero** separate connection system — fixes were applied strictly within the existing Prototype Connection Map architecture.
- Introduces **zero** database schema or migration changes (`appliedMigrationCount: 4`).
- Does **not** create Stage 16 or modify Stage 16 scope.

---

## 3. Root Cause

The Prototype Connection Map overlay is rendered inside an `SVGSVGElement` in `apps/web/views/partials/canvas-viewport.ejs`:

```html
<svg class="canvas-prototype-overlay" data-prototype-overlay aria-hidden="true" hidden></svg>
```

The previous implementation in `apps/web/public/js/editor/prototypeOverlay.js` toggled overlay visibility using:

```js
svgEl.hidden = !active;
```

Because `SVGElement` does **not** reflect the HTML `hidden` property to the DOM `hidden` attribute, setting `svgEl.hidden = false` failed to remove the existing `hidden` attribute from `<svg>`. As a result, the global CSS rule:

```css
[hidden] { display: none !important; }
```

(along with `.canvas-prototype-overlay[hidden] { display: none; }`) kept the entire SVG overlay permanently hidden at `display: none` (`0×0` bounding box). Connection handles were therefore invisible even though the JavaScript controller attempted to activate the overlay.

---

## 4. Files Modified

Only the three Stage 15.8 files below were modified for the handle visibility and overlay stabilization fix:

1. `apps/web/public/js/editor/prototypeOverlay.js`
2. `apps/web/public/css/editor.css`
3. `tests/stage15-prototype-system.test.js`

---

## 5. SVG Visibility Fix

In `apps/web/public/js/editor/prototypeOverlay.js`:

- Added `setHidden(el, shouldHide)` helper to reliably toggle visibility across both real `SVGSVGElement` instances and mock DOM environments:
  - Removes the DOM `hidden` attribute (`removeAttribute('hidden')`) when visible, or sets it (`setAttribute('hidden', '')`) when hidden.
  - Synchronizes `aria-hidden` (`'false'` when visible, `'true'` when hidden).
  - Mirrors the `.hidden` property (`el.hidden = Boolean(shouldHide)`).
- Ensured both `svgEl` and `badgesEl` follow the active editor mode:
  - **Prototype Mode** (with preview closed): overlay is visible (`hidden` removed, `aria-hidden="false"`).
  - **Design Mode**: overlay is hidden (`hidden` restored, `aria-hidden="true"`), SVG children are cleared, and transient hover state is reset.
- Preserved read-only hiding rules under `.hf-fig-app.is-read-only`.

---

## 6. Viewport & Positioning Improvements

- **SVG `viewBox` Synchronization (`prototypeOverlay.js`)**: Each render synchronizes `viewBox="0 0 ${vp.width} ${vp.height}"` directly against `state.canvasEngine?.getViewport?.()`, keeping exact `1:1` coordinate mapping with the canvas viewport across zoom, pan, layout resize, Frame movement, and Frame resizing.
- **Connection Handle Horizontal Offset (`prototypeOverlay.js`)**: Shifted the `r="8"` connection handle center from `+12px` to `+16px` (`handleVp.x + 16`) so the `16×16` circular handle sits cleanly to the right of the east resize handle without overlapping it, preserving normal Frame resizing interactions.

---

## 7. Hover & Selected States

- **Frame Hover Tracking (`prototypeOverlay.js`)**: Added `hoveredFrameId` tracking via `viewportEl` `pointermove` and `pointerleave` events with in-place `.is-hovered` class toggling (avoiding unnecessary DOM rebuild churn).
- **Large Page Usability (`>24` Frames)**: Ensured hovered Frames reveal their connection handle on demand even on Pages containing more than `24` Frames.
- **Visual Contrast & Styling (`editor.css`)**: Enhanced `.proto-connect-handle` visibility and contrast against the dark canvas, including distinct `.is-hovered` and `.is-selected` drop-shadow/stroke feedback, without obstructing normal Frame selection, dragging, resizing, or panning.

---

## 8. Drag-to-Connect Behavior

Preserved and stabilized the full drag-to-connect interaction lifecycle inside `prototypeOverlay.js`:

- Renders a temporary draft SVG Bezier preview (`.proto-noodle-path.is-draft`) tracking the pointer accurately.
- Highlights valid destination Frames with destination drop-ring feedback (`.proto-drop-ring`).
- Creates a valid interaction connection when released over a valid destination Frame.
- Cancels safely when released over an invalid destination (empty canvas or self-drop) without creating interactions.
- Supports `Escape` to cancel active drags safely.
- Releases pointer capture and cleans up temporary state (`hoveredFrameId`, `hoveredInteractionId`, `dragSession`).
- Maintains correct attachment and routing across Frame movement, Frame resizing, zoom, and pan.
- Preserves existing connection selection, destination retargeting (`.proto-noodle-dest`), fanning/self-loop routing, and `Delete` ownership behavior.

---

## 9. Regression Tests

Expanded `tests/stage15-prototype-system.test.js` from `6/6` to **`7/7` PASS** (`1823.368847ms`) by adding explicit handle visibility and overlay regression coverage starting with the DOM `hidden` attribute set (mirroring `canvas-viewport.ejs`):

1. SVG `hidden` attribute removal in Prototype Mode and restoration in Design Mode, plus `aria-hidden` synchronization.
2. SVG `viewBox` synchronization with viewport dimensions.
3. Handle coordinate accuracy across zoom and pan.
4. Handle tracking during Frame movement.
5. Handle tracking during Frame resizing.
6. Selection changes, hidden Frame suppression, and deleted Frame cleanup.
7. Frame hover affordance with in-place `.is-hovered` updates and `pointerleave` cleanup.
8. Hover-to-reveal handle usability on Pages containing more than `24` Frames.
9. Safe drag cancellation on `Escape`, empty-canvas drop, and self-drop without creating interactions.
10. Prototype and Design Mode visibility switching plus zero duplicate handles on repeated renders.

---

## 10. Full Verification Results

| Check | Command / Tool | Actual Result | Status |
| :--- | :--- | :--- | :--- |
| Stage 15.8 Overlay Suite | `node --test tests/stage15-prototype-system.test.js` | **`7/7` passed** (`0` fail, `1823.368847ms`) | `PASS` |
| Full Test Suite | `npm test` (`node --test tests/*.test.js`) | **`250/250` passed** (`0` fail, `0` cancelled, `0` skipped, `33667.237278ms`) | `PASS` |
| Database Integrity | `npm run db:check` | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`) | `PASS` |
| Production Build | `compile_applet` | `Build succeeded - the applet is compiled` | `PASS` |
| JavaScript Syntax Lint | `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 203 JavaScript modules.` | `PASS` |
| Automated Browser Verification | Headless Chromium (Playwright) | All handle visibility, interaction, transform, and error-free assertions passed (`0` console, `0` page, `0` HTTP `>=400` errors) | `PASS` |

---

## 11. Browser Verification

Verified live in **automated headless Chromium via Playwright** against an isolated Express + SQLite server with zero console errors, zero page errors, and zero HTTP `>= 400` responses:

- **Visible Rendered Handle & `viewBox`**: Connection handle renders visibly as a `16×16` blue circle with white stroke and `+` glyph inside a `viewBox` matching the viewport bounding box pixel-for-pixel (`898×860`).
- **Hit-Test & Resize Clearance**: `document.elementFromPoint(cx, cy)` hits `.proto-connect-handle` directly (unblocked by overlays), and the east resize handle remains unblocked with clear separation.
- **Drag-to-Connect**: Dragging renders `.proto-noodle-path.is-draft` and `.proto-drop-ring`, creates a valid connection on release over a destination Frame, and exposes the retarget handle and inspector card on completion.
- **Safe Cancellation**: Pressing `Escape` and releasing over empty canvas cancel safely with `0` connections created.
- **Live Geometry Sync**: Handle tracks Frame movement (`+60px` drag), Frame resizing (`+40px` east handle drag), zoom, and wheel pan.
- **Mode Switching**: Switching back to Design Mode restores the DOM `hidden` attribute, sets `display: none`, and clears rendered handles.

> **Important Distinction**: Automated headless Chromium verification confirms runtime behavior, **not** owner-performed manual visual approval. Stage 15 and Stage 15.8 therefore remain **`Implementation Complete — Manual Visual Verification Pending`**.

---

## 12. Documentation Changes

Stage 15.8 is officially documented and cross-linked across the project documentation:

- **Official Milestone Document**: [`docs/stages/STAGE-15.8.md`](STAGE-15.8.md) *(this file)*
- **Parent Stage Document**: [`docs/stages/STAGE-15.md`](STAGE-15.md) *(includes Milestone History link to `STAGE-15.8.md`)*
- **Primary Docs**: [`docs/ROADMAP.md`](../ROADMAP.md), [`docs/PROJECT.md`](../PROJECT.md), [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md), [`docs/TESTING.md`](../TESTING.md), [`docs/CHANGELOG.md`](../CHANGELOG.md)
- **Cumulative Docs (`docs/FULL/`)**: [`README.md`](../FULL/README.md), [`FULL-ROADMAP.md`](../FULL/FULL-ROADMAP.md), [`FULL-PROJECT.md`](../FULL/FULL-PROJECT.md), [`FULL-ARCHITECTURE.md`](../FULL/FULL-ARCHITECTURE.md), [`FULL-FEATURES.md`](../FULL/FULL-FEATURES.md), [`FULL-TESTING.md`](../FULL/FULL-TESTING.md), [`FULL-CHANGELOG.md`](../FULL/FULL-CHANGELOG.md), [`MASTER-PROJECT-CONTEXT.md`](../FULL/MASTER-PROJECT-CONTEXT.md)

---

## 13. Remaining Limitations

- **Manual Visual Approval Pending**: Owner-performed manual visual inspection of Stage 15 and Stage 15.8 in a live browser is still pending; neither milestone is marked `Approved`.
- **Stage 15 Parent Scope Limitations Remain Unchanged**:
  - Smart Animate is intentionally omitted (not implemented).
  - Keyboard / Gamepad prototype triggers are not implemented.
  - PDF export produces a valid PDF 1.4 document wrapping a rendered raster JPEG image rather than native vector PDF primitives.
  - Document sharing supports persistent load/save collaboration without real-time multiplayer cursors or CRDT presence.
- **Stage 16 Not Started**: Stage 16 — Performance & Optimization remains `Planned — Not Started`.
