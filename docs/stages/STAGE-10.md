# STAGE 10 — UNDO / REDO SYSTEM

- **Stage ID**: `STAGE-10`
- **Target Version**: `0.11.0`
- **Status**: `Ready for Review` *(NOT `Approved` — awaiting explicit user approval)*
- **Date**: `2026-12-27`
- **Active Runtime**: `Node.js v22.24.0` (`SQLite 3.54.1`, `Express 4`, `EJS 7`, Vanilla JS ES Modules)

## 1. Objective
Implement a centralized, framework-independent, transactional Undo/Redo command history system for HF Fig that restores actual Document Engine state (never just visual pixels or ephemeral UI state) across all existing editor mutations.

## 2. Core Architecture (`packages/editor-core/src/history/`)
Zero direct DOM, `window`, `document`, Canvas, Express, EJS, `localStorage`, or SQLite references:
- `historyConstants.js` — `DEFAULT_HISTORY_LIMIT = 100`, `DEFAULT_NUDGE_COALESCE_MS = 400`, `HISTORY_COMMAND_TYPES`, `PATCHABLE_NODE_FIELDS`, `HISTORY_INFO`.
- `historyErrors.js` — `HistoryError`.
- `historySnapshots.js` — `cloneHistoryValue`, `areHistoryValuesEqual`, `getNodeSiblingIndex`, `captureNodePatchSnapshots`, `applyNodePatchSnapshots`, `hasPatchSnapshotChanges`, `convertPropertySnapshotToPatches`, `captureSubtreeSnapshot`, `collectSubtreeSnapshotIds`, `filterRootNodeIds`, `restoreSubtreeSnapshots` (sorted ascending `index` for exact sibling restoration), `capturePagePatchSnapshot`, `applyPagePatchSnapshot`.
- `historyCommand.js` — `createHistoryCommand` (with pure `merge()` callback for coalescing and `timestamp: null` default so injected `clock()` governs timing), `createNodePatchCommand`, `createInsertSubtreeCommand`, `createDeleteSubtreeCommand`, `createHierarchyMoveCommand`, `createPagePatchCommand`, `createCompositeCommand`.
- `historyTransaction.js` — `createTransactionController` (nested `begin`/`commit`; inner `rollback` marks outer aborted and unwinds cleanly).
- `historyManager.js` — `createHistoryManager(options)` (`execute`, `record`, `undo`, `redo`, `canUndo`, `canRedo`, `clear`, `getHistoryState`, `getUndoDescription`, `getRedoDescription`, `beginTransaction`, `commitTransaction`, `rollbackTransaction`, `onChange`, `destroy`, `maxEntries = 100`, redo invalidation, stack-safe error recovery, nudge coalescing with origin cancellation).
- `historyIntegration.js` — `recordNodePatchIfChanged`, `recordCreateNode`, `recordDuplicateNode`, `recordDeletedSubtrees`, `recordHierarchyChange`, `recordPagePatchIfChanged`.
- `index.js` — barrel export re-exported by `packages/editor-core/src/index.js`.

## 3. Editor Integrations
- **Single Source of Truth**: `state.engine` remains the sole document store; `state.historyManager` instantiated in `apps/web/public/js/core/state.js`.
- **Document Engine (`packages/document-engine/src/engine.js`)**: Small metadata-merge fix so keys explicitly set to `undefined` are deleted during `updateNode()`, ensuring lossless undo restoration of metadata keys such as `customName`.
- **Selection Engine (`selectionEngine.js`)**: `endMove`, `endResize`, `endRotate`, `endEndpointEdit`, and coalesced `nudge`.
- **Drawing Tools (`viewport.js`)**: Completed `rectangle`, `ellipse`, `line`, `arrow`, `frame`, and `section` gestures record 1 `CREATE_NODE` entry with `priorSelectedIds`.
- **Text Editor (`textEditor.js`)**: `mode: 'create'` + initial typing commits 1 `CREATE_NODE` entry on commit (`Escape` deletes with 0 entries); `mode: 'edit'` commits 1 `TEXT_EDIT` entry on commit (`Escape` restores with 0 entries).
- **Inspector (`inspector.js`)**: 1 entry per scrub commit, numeric `Enter`/`blur`, select `change`, choice button `click`, checkbox `change`, and color picker commit/end (including `page-bg`); `Escape`/rollback produces 0 entries.
- **Layers Panel (`layersPanel.js`, `sidebar.js`)**: `visibility`, `lock`, `rename` (preserving `TEXT` `metadata.customName`), `duplicate`, `delete` (full subtree with exact IDs & sibling index), `reorder`, and `reparent`.
- **Topbar & Keyboard (`topbar.ejs`, `toolbar.js`, `keyboard.js`)**: Real `data-action="undo"` / `data-action="redo"` buttons (disabled by default, live descriptions & tooltips via `tooltip:refresh`), `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, and `Ctrl+Y` strictly guarded against active typing/inputs/inline text editing.

## 4. Verification Summary
- `npm test`: **87/87 PASS** (`0` failures, `4385.49ms`) — including new `tests/history-engine.test.js` (9 suites) and updated `tests/app-regression.test.js`.
- `compile_applet`: **PASS**
- `lint_applet`: **PASS (`Syntax verified for 113 JavaScript modules.`)**
- SQLite (`./storage/hf-fig.db`): **`integrity_check: ok`** (`__drizzle_migrations`, `assets`, `documents`, `pages`; zero schema changes; note `./storage/figmi.db` is not present in this workspace's `/storage/` directory).
- Live Browser Click Verification: **NOT PERFORMED (`NO_HEADLESS_BROWSER`)**.

## 5. Stop Condition
Stage 10 is **`Ready for Review`**. Stage 11 has **NOT** started. Awaiting explicit user approval.
