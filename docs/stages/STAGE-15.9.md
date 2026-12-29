# Stage 15.9 — Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement

> **Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Parent Stage:** [Stage 15 — HF Frame Prototyping, Export & Sharing System](STAGE-15.md) (`Implementation Complete — Manual Visual Verification Pending`)  
> **Previous Milestone:** [Stage 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization](STAGE-15.8.md) (`Implementation Complete — Manual Visual Verification Pending`)  
> **Milestone:** `15.9`  
> **Project / Product:** HF Studio / HF Frame  
> **Version Target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Next Stage:** Stage 16 — Performance & Optimization (`Planned — Not Started`)  
> **Automated Tests:** **`252/252` PASS** (`npm test`, `0` fail, `0` cancelled, `0` skipped, `33884.206759ms`, including `9/9` `tests/stage15-proto-export-share.test.js` & `7/7` `tests/stage15-prototype-system.test.js`)  
> **Build / Lint / DB / Browser:** `compile_applet` PASS, `lint_applet` PASS (`203` JS modules), `npm run db:check` `healthy: true` (`storage/hf-studio.db`, `4` migrations, `7` tables), `npx drizzle-kit check` PASS (`Everything's fine`), Automated Headless Chromium Verification PASS *(owner-performed manual visual verification pending)*

---

## 1. Overview and Status

Milestone **15.9** completes three cohesive **Prototype System** enhancements inside **HF Frame** without altering the database schema, modifying unrelated Stage 15 workflows, or beginning Stage 16:

1. **Per-Frame Prototype Flows (`Flows` vs `Flow starting point`)**: Transforms the Prototype inspector panel to match selection context—showing a compact clickable list of all document flows (`Flows`) with `Interaction` and `Preferences` hidden when nothing is selected, and switching to the enclosing top-level Frame's individual **`Flow starting point`** when a Frame or child layer is selected.
2. **Per-Frame Scroll Overflow Preferences**: Adds a **Preferences → Scroll overflow** control for selected `FRAME` nodes supporting `No scrolling`, `Horizontal`, `Vertical`, and `Both directions`, backed by `node.metadata.prototypeScroll`, recursive child bounds calculation (`computeFrameScrollBounds`), Undo/Redo, and interactive wheel scrolling in Prototype Preview and the standalone Prototype Player.
3. **One Frame — One Flow Rule & Flow Replacement**: Enforces a strict **1 flow per Frame** invariant across document normalization, flow creation, and starting-point reassignment—replacing any prior flow on the target Frame rather than accumulating duplicate flows, syncing open flow descriptions and UI panels, and supporting single-command Undo/Redo restoration.

- **Stage 15.9 Status:** **`Implementation Complete — Manual Visual Verification Pending`**
- **Parent Stage 15 Status:** **`Implementation Complete — Manual Visual Verification Pending`** *(not `Approved`)*
- **Stage 16 Status:** **Performance & Optimization — `Planned — Not Started`**

---

## 2. Parent Stage 15

Stage 15.9 belongs exclusively under **[Stage 15 — HF Frame Prototyping, Export & Sharing System](STAGE-15.md)** and builds upon Stage 15 and **[Stage 15.8](STAGE-15.8.md)**:

- Preserves all completed Stage 15 and Stage 15.8 functionality (Design/Prototype mode switching, SVG Connection Map handle visibility and drag-to-connect, triggers/actions/transitions without Smart Animate, multi-flow fullscreen Preview and standalone `/share/proto/:uuid` Player, `PNG`/`JPEG`/`SVG`/`PDF` export, and owner-controlled sharing under the closed account system).
- Introduces **zero** new Drizzle database migrations (`appliedMigrationCount: 4` across SQLite `storage/hf-studio.db`) — all new per-frame scroll preferences reuse `node.metadata.prototypeScroll` inside `pages.nodes_json`, while flows remain in `documents.metadata_json.prototype.flows`.
- Does **not** create Stage 16 or modify Stage 16 scope.

---

## 3. Per-Frame Flow Architecture

Per-frame flow behavior spans pure core operations in `@hf-fig/editor-core`, the EJS Prototype inspector partial, and the inspector controller:

- **Flow Ownership & Lookup (`packages/editor-core/src/prototype/prototypeOperations.js`, `apps/web/public/js/components/prototypePanel.js`)**:
  - Flows persist at the document level in `documents.metadata_json.prototype.flows` with `{ id, name, startFrameId, pageId, description }`, while ownership is anchored to a top-level `FRAME` (`frame.type === 'FRAME' && frame.parentId === null`).
  - `findEnclosingTopLevelFrame(engine, nodeId)` resolves the enclosing top-level `FRAME` whether the user selects the Frame directly or selects any nested child layer inside it.
  - `getActiveFrameFlow(flows)` in `prototypePanel.js` filters document flows to the single normalized flow whose `startFrameId` matches that enclosing top-level Frame (`flows.find((f) => f.startFrameId === enclosing.id)`).
- **Zero-Placeholder Clean Inspector DOM (`apps/web/views/partials/inspector/prototype.ejs`, `apps/web/public/css/editor.css`)**:
  - Uses explicit visibility attributes via `setElHidden(el, shouldHide)` on `[data-action="proto-add-flow"]`, `[data-action="proto-remove-flow"]`, `[data-proto-interactions-divider]`, `[data-proto-interactions-section]`, `[data-proto-preferences-divider]`, and `[data-proto-preferences-section]`.
  - When a selected Frame has no flow, `.proto-flows-list:empty` collapses cleanly without extra gaps or helper text.
- **UI3 Input & Custom Dropdown Alignment (`editor.css`, `dropdown.js`)**:
  - `.proto-flow-row` renders an equal-width flex pair (`flex: 1 1 0; min-width: 0`) for the flow name `<input>` and custom Frame `<select>` (`hf-select--proto`), followed by the fixed description toggle icon button (`#ico-description`).

---

## 4. Empty Selection State — All Flows

When **no Frame or layer is selected** (`!getPrimarySelectedNode(state)`), `prototypePanel.js` enters the empty-selection overview mode:

- **Header Title**: `[data-proto-flows-title]` is set to **`Flows`**.
- **Action Buttons Hidden**: Both the add (`+`, `[data-action="proto-add-flow"]`) and remove (`−`, `[data-action="proto-remove-flow"]`) header buttons are hidden via `setElHidden(..., true)`.
- **Compact Clickable Overview List**:
  - If flows exist, renders one `.proto-flow-overview-row` per document flow containing a full-width clickable `.proto-flow-list-item` button displaying `flow.name` (and a tooltip showing `"${flow.name} (${startFrame.name})"` or missing-frame indicator).
  - If no flows exist (`flows.length === 0`), displays the plain note `"Select a frame to add a flow starting point."`.
  - If a flow's starting Frame was deleted (`!startFrame`), marks the row `.is-invalid` and reveals an inline `Remove` button (`is-danger`) for writable sessions.
- **Interaction & Preferences Hidden**:
  - `[data-proto-interactions-divider]` and `[data-proto-interactions-section]` are hidden via `setElHidden(..., true)`, `selectionLabelEl` resets to `'No layer selected'`, and stale `selectedInteractionId` / `selectedConnectionSource` state is cleared cleanly.
  - `[data-proto-preferences-divider]` and `[data-proto-preferences-section]` are also hidden because no `FRAME` is selected.

---

## 5. Selected Frame State — Flow Starting Point

When a **Frame or nested child layer is selected**, `prototypePanel.js` switches to per-frame flow mode:

- **Header Title**: `[data-proto-flows-title]` switches to **`Flow starting point`**.
- **Contextual Header Toggle (`+` vs `−`)**:
  - **When the enclosing Frame has NO flow**: `+` (`proto-add-flow`) is shown and enabled (respecting read-only mode), `−` (`proto-remove-flow`) is hidden, and `flowsListEl` is cleared (`flowsListEl.replaceChildren()`) with zero placeholder note (styled cleanly via `.proto-flows-list:empty`).
  - **When the enclosing Frame HAS a flow**: `+` is hidden, `−` is shown with `removeFlowBtn.dataset.flowId = activeFrameFlow.id`, and the single flow card (`.proto-flow-card`) renders:
    - Editable flow name `<input>` (`maxLength = 80`, updating via `updatePrototypeFlow`).
    - Custom dropdown `<select class="proto-select proto-flow-start-select">` initialized via `initCustomSelects({ root: flowsListEl, bus })` listing valid document top-level Frames (`listDocumentFrames`).
    - Expandable flow description toggle (`#ico-description`, stateful via `openFlowDescriptionIds`) and description `<textarea>` (`maxLength = 240`).
    - Orphaned-frame error row with one-click `Remove` button if the starting frame no longer exists.
- **Interaction Section Shown**: `[data-proto-interactions-divider]` and `[data-proto-interactions-section]` are unhidden, showing `{selectedNode.name} (${selectedNode.type.toLowerCase()})` and the selected node's interaction list.

---

## 6. Flow Selection and Navigation

Clicking any item `.proto-flow-list-item` in the empty-selection `Flows` overview executes direct canvas navigation and selection:

1. Verifies the target starting Frame (`startFrame`) still exists in `frameMap`.
2. Emits `bus.emit('search:navigate', { pageId: startFrame.pageId, nodeId: startFrame.id })`, reusing the Stage 14.7 / viewport camera centering pipeline (`navigateViewportToTarget()` in `apps/web/public/js/editor/viewport.js`) to switch pages if necessary and center the viewport on the flow's starting Frame.
3. Selects the Frame on canvas (`state.selectionEngine.select(startFrame.id)`) and emits `bus.emit('selection:changed', { ids: [startFrame.id] })`, which automatically transitions the Prototype panel from the `Flows` overview to that Frame's `Flow starting point` (and displays `Interaction` and `Preferences` for the newly selected Frame).

---

## 7. Per-Frame Scroll Overflow Preferences

Each `FRAME` node supports independent scroll overflow settings in **Prototype Mode**:

- **Template & Placement (`apps/web/views/partials/inspector/prototype.ejs`)**:
  - Rendered below `Interaction` (separated by `[data-proto-preferences-divider]` and `[data-proto-preferences-section]`, above the `Present Prototype` CTA).
  - Grid layout `.proto-field-grid.proto-preferences-grid` renders label **`Scroll overflow`** paired with `<select class="proto-select proto-scroll-select" data-proto-scroll-select aria-label="Scroll overflow">` wired into the unified Stage 10.7/15.2 custom dropdown controller (`initCustomSelects({ root: preferencesSectionEl, bus })` and `syncCustomSelect(scrollSelectEl)`).
- **Visibility Rule (`renderPreferences()` in `prototypePanel.js`)**:
  - Shown **only** when `selectedNode && selectedNode.type === 'FRAME'`.
  - Hidden when nothing is selected, or when a non-`FRAME` node (such as a `RECTANGLE`, `ELLIPSE`, `TEXT`, `GROUP`, or nested non-frame layer) is selected.
- **Metadata Persistence (`packages/editor-core/src/prototype/prototypeOperations.js`)**:
  - Stored per-frame in `node.metadata.prototypeScroll` inside `pages.nodes_json` (`getFramePrototypeScroll(node)` defaults to `'none'`).
  - `setFramePrototypeScroll(engine, nodeId, mode)` validates `node.type === 'FRAME'` (rejecting non-frame nodes with `{ ok: false, error: 'Scroll overflow can only be set on a Frame.' }`), normalizes unknown modes via `normalizePrototypeScroll(raw)` to `'none'`, and explicitly sets `nextMetadata.prototypeScroll = undefined` when reset to `'none'` so shallow metadata merges in `document-engine` clean the key rather than leaving stale properties behind.
  - Emits `markDocChanged({ source: 'frame-scroll-pref', nodeId, scroll })`; `prototypePanel.js` intentionally skips rebuilding the panel DOM on `frame-scroll-pref` events so open dropdown/focus state is never disrupted.

---

## 8. Scroll Overflow Modes

Exported from `packages/editor-core/src/prototype/prototypeOperations.js` (and re-exported by `packages/editor-core/src/index.js`):

| Mode Constant (`PROTOTYPE_SCROLL_MODES`) | Stored Value (`prototypeScroll`) | UI Label (`PROTOTYPE_SCROLL_OPTIONS`) | Runtime Behavior |
| :--- | :--- | :--- | :--- |
| `NONE` | `'none'` *(key omitted via `undefined`)* | `No scrolling` | Fixed frame viewport (`scrollOffsetX = 0`, `scrollOffsetY = 0`); wheel events do not scroll frame contents. |
| `HORIZONTAL` | `'horizontal'` | `Horizontal` | Scrolls horizontally within `[0, bounds.maxX]`. Vertical mouse wheel deltas (`event.deltaY` when `deltaX === 0`) also scroll horizontally for mouse ergonomics. |
| `VERTICAL` | `'vertical'` | `Vertical` | Scrolls vertically within `[0, bounds.maxY]`. |
| `BOTH` | `'both'` | `Both directions` | Scrolls independently along both axes (`[0, bounds.maxX]` and `[0, bounds.maxY]`). |

- **Overflow Bounds Calculation (`computeFrameScrollBounds(engine, frame)`)**:
  - Recursively traverses all visible descendants via `node.childIds` (`if (!node || node.visible === false) return`).
  - Compares descendant bounding edges (`position.x + size.width`, `position.y + size.height`) in world document coordinates against the frame's own right (`fx + fw`) and bottom (`fy + fh`) edges.
  - Returns `{ maxX: Math.max(0, Math.round(maxRight - (fx + fw))), maxY: Math.max(0, Math.round(maxBottom - (fy + fh))) }`.

---

## 9. Preview and Prototype Player Scrolling Behavior

Both **Prototype Preview** (`apps/web/public/js/editor/prototypePreview.js`) and **Standalone Prototype Player** (`/share/proto/:uuid` in `apps/web/public/js/pages/prototypePlayer.js`) integrate `getFramePrototypeScroll` and `computeFrameScrollBounds`:

- **Shared Runtime Logic (`onCanvasWheel` / `wheel` listener `{ passive: false }`)**:
  1. Ignores wheel scrolling while an overlay modal (`activeOverlay`) is open or if no frame is active.
  2. Reads `mode = getFramePrototypeScroll(frame)`; exits immediately if `mode === 'none'`.
  3. Computes `bounds = computeFrameScrollBounds(engine, frame)` and clamps `(nextX, nextY)` to `[0, bounds.maxX]` / `[0, bounds.maxY]`.
  4. Translates vertical mouse wheel (`event.deltaY !== 0` when `deltaX === 0`) to horizontal movement when `mode === 'horizontal'`.
  5. Calls `event.preventDefault()`, updates `scrollOffsetX` / `scrollOffsetY`, and re-renders the current frame only when offset changes.
- **Camera & Hit-Test Synchronization**:
  - `renderFrameToCanvas` offsets camera origin by `(+scrollOffsetX, +scrollOffsetY)`.
  - Pointer hit-testing (`pointerToDocPoint` in `prototypePreview.js`; `hitNodeAtCanvasEvent` in `prototypePlayer.js`) adds `(scrollOffsetX, scrollOffsetY)` so clickable/hover/drag interactive elements remain accurately aligned while scrolled.
  - Navigating to another frame, going Back, restarting flow, or closing preview resets `scrollOffsetX = 0` and `scrollOffsetY = 0` (and overlay frames render at `(0, 0)` scroll offset).
- **Verification Distinction *(Transparent Reporting)***:
  - **Standalone Prototype Player (`/share/proto/:uuid`)** wheel scrolling was **verified live in automated headless Chromium (Playwright)** across all four modes (`none` / `vertical` / `horizontal` / `both`), confirming pixel-diff scrolling bounds and reset behavior on frame switch.
  - **Inline Prototype Preview (`prototypePreview.js`)** scroll bounds and `wheel` listener integration were **verified statically by source audit and `tests/stage15-proto-export-share.test.js`**; live headless Chromium wheel interaction inside the inline modal (`prototypePreview.js`) was not separately executed because saved workspace documents open the standalone `/share/proto/:uuid` player on `present-prototype` click.

---

## 10. One Frame — One Flow Rule

Milestone **15.9** enforces a strict **1 Frame = maximum 1 Prototype Flow** invariant across the core engine:

- **Automatic Read Deduplication (`getDocumentFlows(engine, documentId)`)**:
  - Scans normalized flows in `doc.metadata.prototype.flows` and tracks the last array index for each non-null `startFrameId` (`lastIndexByFrame`).
  - Returns only flows with `!f.startFrameId || lastIndexByFrame.get(f.startFrameId) === idx`, guaranteeing legacy documents or hand-edited snapshots with duplicate `startFrameId` entries resolve deterministically to one flow per Frame without corrupting data.
- **Creation Overwrite (`createPrototypeFlow(engine, documentId, { startFrameId, ... })`)**:
  - Validates `startFrameId` is a top-level `FRAME` belonging to `documentId`.
  - Computes `replacedFlows = existing.filter((f) => f.startFrameId === frame.id)` and `keptFlows = existing.filter((f) => f.startFrameId !== frame.id)`.
  - Generates default name `getNextFlowName(keptFlows)` so replacement flows do not skip a flow number merely because the replaced flow on the same Frame held an old name.
  - Saves `[...keptFlows, flow]` and returns `{ ok: true, flow, flows: saved.flows, replacedFlows }`.

---

## 11. Flow Replacement and Starting Point Migration

When reassigning a flow's starting Frame via the `Flow starting point` dropdown (`startSelect`), `updatePrototypeFlow` and `prototypePanel.js` coordinate replacement cleanly:

- **Core Reassignment (`updatePrototypeFlow(engine, documentId, flowId, patch)`)**:
  - When `patch.startFrameId !== undefined`, validates the target frame is a valid top-level `FRAME` in `documentId` and updates `flow.startFrameId` and `flow.pageId`.
  - Identifies any existing other flow already anchored to `nextStartFrameId`:
    - `replacedFlows = nextFlows.filter((f) => f.id !== flowId && f.startFrameId === nextStartFrameId)`
    - Filters `nextFlows` to keep `f.id === flowId || f.startFrameId !== nextStartFrameId`.
  - Saves the updated array and returns `{ ok: true, flow: updated, flows: saved.flows, replacedFlows }`.
- **UI & Description State Sync (`prototypePanel.js`)**:
  - Both `onAddFlowClick` and `startSelect` `'change'` handlers iterate `res.replacedFlows || []` and remove stale IDs from `openFlowDescriptionIds.delete(rf.id)` so replaced flow state does not leak.
  - `startSelect` emits `markDocChanged({ source: 'flow-start-edit', flowId: flow.id })`. Crucially, the `bus.on('prototype:changed')` listener does **not** suppress `'flow-start-edit'` (it only skips `'flow-value-edit'`, `'flow-desc-edit'`, and `'frame-scroll-pref'`), ensuring the source Frame immediately drops the migrated flow card and flips `+`/`−` state while the destination Frame reflects the new flow cleanly.

---

## 12. Undo/Redo Integration

All Stage 15.9 state changes integrate with the transactional Command History system (`HISTORY_COMMAND_TYPES.PROTOTYPE_CHANGE`, `@hf-fig/editor-core`):

- **Per-Frame Scroll Overflow (`onScrollPrefChange`)**:
  - Captures before/after `['metadata']` node snapshots via `captureNodePatchSnapshots` / `recordNodePatchIfChanged` (`Description: 'Update scroll overflow'`).
  - Restores both `node.metadata.prototypeScroll` and selection on Undo/Redo, re-syncing `renderPreferences()` and the custom `<select>` display value (`syncCustomSelect(scrollSelectEl)`).
- **Flow Creation, Overwrite & Starting Point Migration (`onAddFlowClick`, `startSelect` change, `removeFlowById`)**:
  - Captures before/after document `['metadata']` snapshots via `captureDocumentPatchSnapshot` / `recordDocumentPatchIfChanged`.
  - Because the entire `metadata.prototype.flows` array is snapshotted atomically before replacement, pressing `Ctrl/Cmd+Z` after overwriting or migrating a flow onto another Frame restores **both** the removed/overwritten flow on its original Frame and the prior state of the moved flow in a single Undo step (and `Ctrl/Cmd+Shift+Z` / `Ctrl+Y` cleanly re-applies the replacement).
- **History Re-render Hook**:
  - `bus.on('history:applied', render)` updates `renderFlows()`, `renderInteractions()`, and `renderPreferences()` automatically after any Undo/Redo action.

---

## 13. Regression Tests

### Stage 15.9 Source Files Modified / Added *(Recorded Prior to Documentation Freeze)*
1. `packages/editor-core/src/prototype/prototypeOperations.js` — `getDocumentFlows` per-frame deduplication, `createPrototypeFlow` & `updatePrototypeFlow` replacement (`replacedFlows`), `PROTOTYPE_SCROLL_MODES`, `PROTOTYPE_SCROLL_OPTIONS`, `normalizePrototypeScroll`, `getFramePrototypeScroll`, `setFramePrototypeScroll`, `computeFrameScrollBounds` (traversing `childIds`).
2. `packages/editor-core/src/index.js` — Re-exported scroll constants and helpers.
3. `apps/web/views/partials/inspector/prototype.ejs` — Empty-selection hidden attributes for `Interaction` & `Preferences`, `[data-proto-flows-title]`, and `<select data-proto-scroll-select>`.
4. `apps/web/public/js/components/prototypePanel.js` — Empty vs selected flow views, clickable flow navigation (`search:navigate` + `selectionEngine.select`), `Preferences` / `Scroll overflow` controller + Undo/Redo, `openFlowDescriptionIds` pruning, and `flow-start-edit` re-render sync.
5. `apps/web/public/js/editor/prototypePreview.js` — Integrated `getFramePrototypeScroll`, `computeFrameScrollBounds`, `scrollOffsetX`/`scrollOffsetY`, and `{ passive: false }` wheel handler.
6. `apps/web/public/js/pages/prototypePlayer.js` — Integrated `getFramePrototypeScroll`, `computeFrameScrollBounds`, `scrollOffsetX`/`scrollOffsetY`, and `{ passive: false }` wheel handler on `/share/proto/:documentId`.
7. `apps/web/public/css/editor.css` — Styles for `.proto-flows-list:empty`, `.proto-flow-overview-row`, `.proto-flow-list-item`, `.proto-flow-row` equal-width flex inputs, and `.proto-preferences-grid`.
8. `tests/stage15-proto-export-share.test.js` — Added Tests 8 and 9 covering Stage 15.9 per-frame scroll preferences, bounds math, preview/player wiring, and 1-flow-per-frame replacement.

### Automated Unit & Integration Suites Verified Directly
- **`tests/stage15-proto-export-share.test.js` (`9/9` PASS, `2903.627535ms`)**:
  - **Tests 1–7**: Preserved all Stage 15 & Stage 15.2 checks (interactions, flows, duplicate/delete safety, `PNG`/`JPEG`/`SVG`/`PDF` export, owner-controlled sharing, unified custom dropdowns, strict CSP).
  - **Test 8 (`Stage 15.8+ per-frame Prototype Preferences: Scroll overflow persistence, bounds, and player wiring`)**: Verifies `PROTOTYPE_SCROLL_OPTIONS` & `PROTOTYPE_SCROLL_MODES`, per-frame `getFramePrototypeScroll` / `setFramePrototypeScroll` independence, clean `undefined` key removal on `'none'`, unknown mode fallback (`'diagonal'` → `'none'`), non-`FRAME` rejection, `computeFrameScrollBounds()` traversing `node.childIds` (`{ maxX: 200, maxY: 300 }`), and static wiring in `prototype.ejs`, `prototypePanel.js`, `prototypePreview.js`, and `prototypePlayer.js`.
  - **Test 9 (`Stage 15.8+ 1 flow per frame: creating or moving a flow onto a frame overwrites its previous flow`)**: Verifies `createPrototypeFlow` overwrites an existing flow on the same Frame (`replacedFlows`), preserves flows on other Frames, and `updatePrototypeFlow({ startFrameId })` overwrites any destination Frame's previous flow leaving a single flow.
- **`tests/stage15-prototype-system.test.js` (`7/7` PASS, `1722.298979ms`)**:
  - All Stage 15 and Stage 15.8 stabilization, connection handle visibility, SVG `hidden`/`aria-hidden`, `viewBox` sync, hover/selection, drag-to-connect, and SQLite round-trip regression tests pass with zero failures.
- **Automated Browser Coverage (Headless Chromium via Playwright)**:
  - Executed prior to documentation freeze against live Express + SQLite with `0` console errors, `0` page errors, and `0` HTTP `>= 400` responses:
    - Verified Prototype inspector empty selection (`Flows`, clickable flow navigation to frame, hidden `Interaction`/`Preferences`), Frame selection (`Flow starting point`, `Interaction`, `Preferences → Scroll overflow` with 4 custom dropdown options, per-frame independence, non-frame layer hiding `Preferences`), and Undo/Redo on scroll overflow and 1-flow-per-frame flow overwrite via `Flow starting point` dropdown.
    - Verified standalone Prototype Player (`/share/proto/:uuid`) real wheel scrolling across `No scrolling`, `Vertical`, `Horizontal`, and `Both directions` plus frame-switch reset.

---

## 14. Full Verification Results

| Check | Command / Tool | Actual Result | Status |
| :--- | :--- | :--- | :--- |
| Stage 15 Export/Share/Preferences/Flow Suite | `node --test tests/stage15-proto-export-share.test.js` | **`9/9` passed** (`0` fail, `2903.627535ms`) | `PASS` |
| Stage 15 Prototype System & Overlay Suite | `node --test tests/stage15-prototype-system.test.js` | **`7/7` passed** (`0` fail, `1722.298979ms`) | `PASS` |
| Full Test Suite | `npm test` (`node --test tests/*.test.js`) | **`252/252` passed** (`0` fail, `0` cancelled, `0` skipped, `33884.206759ms`) | `PASS` |
| Database Integrity | `npm run db:check` | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0` across all `4` `jsonChecks`) | `PASS` |
| Drizzle Schema Check | `npx drizzle-kit check` | Exited `0` (`Everything's fine`) | `PASS` |
| JavaScript Syntax Lint | `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 203 JavaScript modules.` | `PASS` |
| Production Build | `compile_applet` | `Build succeeded - the applet is compiled` *(verified post-implementation; zero code changes since)* | `PASS` |
| Automated Browser Verification | Headless Chromium (Playwright) | Per-frame Flows UI, custom Scroll overflow dropdown, Standalone Player real wheel scroll (`none`/`vertical`/`horizontal`/`both`), 1-flow-per-frame replacement UI, and Undo/Redo passed (`0` console, `0` page, `0` HTTP `>=400` errors) | `PASS` |
| Manual Visual Verification | Owner review in live browser | Pending explicit owner visual review and approval | `PENDING` |

---

## 15. Documentation Changes and Remaining Limitations

### Documentation Synchronized for Stage 15.9
- **Official Milestone Document**: [`docs/stages/STAGE-15.9.md`](STAGE-15.9.md) *(this file)*
- **Parent Stage Document**: [`docs/stages/STAGE-15.md`](STAGE-15.md) *(adds Section `15.9` summary + Milestone History link while preserving Stage 15 & Stage 15.8)*
- **Primary Docs**: [`docs/ROADMAP.md`](../ROADMAP.md), [`docs/PROJECT.md`](../PROJECT.md), [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md), [`docs/TESTING.md`](../TESTING.md), [`docs/CHANGELOG.md`](../CHANGELOG.md)
- **Cumulative Docs (`docs/FULL/`)**: [`README.md`](../FULL/README.md), [`FULL-ROADMAP.md`](../FULL/FULL-ROADMAP.md), [`FULL-PROJECT.md`](../FULL/FULL-PROJECT.md), [`FULL-ARCHITECTURE.md`](../FULL/FULL-ARCHITECTURE.md), [`FULL-FEATURES.md`](../FULL/FULL-FEATURES.md), [`FULL-TESTING.md`](../FULL/FULL-TESTING.md), [`FULL-CHANGELOG.md`](../FULL/FULL-CHANGELOG.md), [`MASTER-PROJECT-CONTEXT.md`](../FULL/MASTER-PROJECT-CONTEXT.md)

### Remaining Limitations
- **Manual Visual Verification Pending**: Owner-performed manual visual verification of Stage 15, Stage 15.8, and Stage 15.9 remains pending; none of these milestones are marked `Approved`. Automated headless Chromium verification proves runtime behavior, not owner visual approval.
- **Inline Preview Wheel Test Coverage**: Real wheel scrolling was driven live in Playwright against the standalone Prototype Player (`/share/proto/:uuid`); inline modal `prototypePreview.js` wheel scrolling shares the identical clamping/bounds logic and is covered statically + via unit/integration assertions, with live modal browser testing remaining part of manual visual review.
- **Parent Stage 15 Scope Constraints Unchanged**: Smart Animate and Keyboard/Gamepad triggers remain intentionally omitted; PDF exports wrap raster JPEG pages in PDF 1.4; sharing uses persistent load/save without real-time CRDT cursors.
- **Stage 16 Untouched**: Stage 16 — Performance & Optimization remains `Planned — Not Started`.
