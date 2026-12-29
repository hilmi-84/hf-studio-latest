# STAGE 09 — Text Engine

- **Stage ID**: `STAGE-09`
- **Status**: **`Ready for Review`** *(awaiting explicit user approval before Stage 10 — Undo/Redo)*
- **Version**: `[0.10.0]`
- **Date**: `2026-12-27`
- **Active Runtime**: `Node.js v22.24.0` (`npm 10.9.9`, `better-sqlite3 13.2.0`; `Node.js v26.15.1 LTS` remains **PENDING RUNTIME MIGRATION**)
- **Database**: `./storage/hf-fig.db` (`SQLite 3.54.1`, `1` migration, `3` app tables, `0` documents — **zero schema changes**)

## 1. Objective
Implement a complete, framework-agnostic **Text Engine** (`@hf-fig/text-engine`) and integrate native `TEXT` creation, inline DOM editing, Canvas 2D rendering, Right Inspector typography/paragraph/decoration/resizing controls, Layers live name sync, and SQLite serialization compatibility inside **HF Fig** without altering database schemas, introducing prohibited frameworks, or starting Stage 10 Undo/Redo.

## 2. Core Architecture (`packages/text-engine/src/`)
Pure ES Modules with **zero direct DOM or Canvas global dependencies** (measurement adapters and layout caches are injected cleanly):
- `constants.js`: `TEXT_ENGINE_INFO`, safe system font fallback stacks (`Inter`, `Arial`, `Helvetica`, `Georgia`, `Times New Roman`, `Courier New`, `monospace`, `sans-serif`, `serif`), weights (`100–900`), alignments (`left|center|right|justify`), vertical alignments (`top|center|bottom`), decorations (`none|underline|strikethrough`), transforms (`none|uppercase|lowercase|capitalize`), auto-resize modes (`width|height|none`), numeric bounds, and `DEFAULT_TEXT_DATA`.
- `validation.js`: Central clamping and normalization (`normalizeTextData`, `normalizeTextFills`, `validateTextData`) covering CRLF normalization, finite font size/line-height/letter-spacing/paragraph-spacing bounds, fill color/opacity validation, and legacy `metadata.text` fallback.
- `textFormatting.js`: `applyTextTransform`, `buildCssFontString`, `resolveFontStack`, `resolveTextFill`, `hexToRgba`.
- `textModel.js`: `getNodeTextData`, `buildTextNodeInput`, `deriveTextLayerName`, `isTextNode`.
- `textMetrics.js`: `createFallbackTextMeasurer`, `createCanvasTextMeasurer` (injected 2D context), `createTextMeasurementCache` (LRU cache).
- `textLayout.js`: Centralized line wrapping, explicit `\n` paragraph breaks, `letterSpacing`, `paragraphSpacing`, `justify` word spacing, `verticalAlign` (`top|center|bottom`) offset calculation, baseline/underline/strikethrough Y coordinates, and cached measurement integration (`computeTextLayout`).
- `textOperations.js`: `computeAutoResizedSize`, `createClickTextNode` (`autoResize: 'width'`), `createDragTextNode` (`autoResize: 'height'`), `updateTextCharacters` (preserving `metadata.customName`), `updateTextStyle` (bidirectional `node.fills` ↔ `node.text.fills` & `metadata.text` sync).
- `textSerialization.js`: `serializeTextNodeData`, `deserializeTextNodeData` (accepts both full node records and serialized `text` payloads).

## 3. Text Data Model & Persistence Compatibility
- `TEXT` nodes carry canonical `node.text` alongside standard `position`, `size`, `rotation`, `opacity`, `visible`, `locked`, `parentId`, `fills`, and `metadata.text` inside Document Engine (`validation.js`, `engine.js`, `serialization.js`, `initialDocument.js`).
- `node.fills`, `node.text.fills`, and `node.metadata.text` stay synchronized across `createNode`, `updateNode`, `exportPageNodesJson`, `importPageNodesJson`, and legacy `metadata.text` migration without altering `database/schema/index.js` or `0000_initial_foundation.sql`.

## 4. Text Tool, Inline Editing & Canvas Integration
- **Text Tool (`T`)**: Activated (`status: 'active'`) in `packages/shared/src/tools.js`. Supports both **click-to-create** (`autoResize: 'width'`) and **drag-to-create** (`autoResize: 'height'`) in `apps/web/public/js/editor/viewport.js`, auto-selecting the new node, opening inline editing immediately, refreshing Layers (`layer:structure-changed`), and updating Inspector controls.
- **Inline DOM Editor (`apps/web/public/js/editor/textEditor.js`, DI `textOps`)**: Aligned 1:1 over `<canvas>` via `.text-editor-overlay[data-text-editor-overlay]` + `<textarea data-text-editor-input>` following zoom, pan, node bounds, and rotation while Canvas suppresses duplicate glyph drawing via `canvasEngine.setEditingTextNodeId(id)`.
  - Preserves `Ctrl/Cmd+A` (select text, not canvas nodes), `Enter`/`Shift+Enter` multiline editing, `Ctrl/Cmd+Enter` & blur/outside-click commit, and pointer/window-blur cleanup (`keyboard.js` & `pan.js` ignore global canvas shortcuts while editing).
  - **Escape Policy**: `mode === 'create'` deletes the uncommitted new text node and restores prior selection; `mode === 'edit'` cancels edits and reverts characters, box dimensions, and exact pre-edit node name.
- **Canvas 2D Rendering (`shapeRenderer.js`, `nodeRenderer.js`, `renderer.js`)**: `renderTextNode()` uses `computeTextLayout()` directly for parity across wrapping, `letterSpacing`, `paragraphSpacing`, `justify`, `verticalAlign`, `textDecoration`, `textTransform`, rotation, opacity, and `FRAME.clipContent`.
- **Resize Mode Transitions (`resizeOperation.js` & `propertyOperations.js`)**: Horizontal (`e`/`w`) canvas resize or Inspector `W` edit transitions `autoResize: 'width'` → `'height'` with recomputed wrapped height; vertical (`n`/`s`/corner) resize or Inspector `H` edit transitions to `'none'`.

## 5. Right Inspector & Layers Panel Synchronization
- Added `apps/web/views/partials/inspector/typography.ejs` and `text-format.ejs`, plus `autoResize` selector in `dimensions.ejs` and `fillOpacity` scrubbable input in `fill.ejs`.
- Extended `packages/editor-core/src/properties/propertyOperations.js` and `apps/web/public/js/components/inspector.js` with live `fontFamily`, `fontSize`, `fontWeight`, `fontStyle`, `textAlign`, `verticalAlign`, `lineHeight`, `letterSpacing`, `paragraphSpacing`, `textDecoration`, `textTransform`, `autoResize`, `fillColor`, and `fillOpacity`, including `Mixed` multi-select support, conditional `[data-text-only-*]` visibility, Stage 08.1/08.2 horizontal scrubbing (`Escape` rollback), and `node:text-changed` emission.
- Updated `apps/web/public/js/components/layersPanel.js` to sync `.layer-label` live on `node:text-changed` without forcing tree rebuilds unless the user manually set `metadata.customName = true`.

## 6. Verification & Notes
- Automated verification: **`78/78` tests PASS** (`npm test`), `compile_applet` PASS, `lint_applet` PASS, SQLite `PRAGMA integrity_check: ok` (`SQLite 3.54.1`, `1` migration, `3` tables; zero schema changes), zero inline `style=`/`on*=` attributes in EJS.
- Headless Chromium/Playwright browser remains unavailable (`NO_HEADLESS_BROWSER`).
- `Node.js v26.15.1 LTS` migration remains **PENDING RUNTIME MIGRATION** (`v22.24.0` active).
- **Next Step**: Await explicit user approval of **`STAGE 09 — READY FOR REVIEW`** before starting **Stage 10 — Undo/Redo System**.
