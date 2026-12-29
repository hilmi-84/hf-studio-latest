# STAGE 16.3 — UI VIRTUALIZATION & DOCUMENT PERSISTENCE OPTIMIZATION

> **Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Project / Product:** HF Studio / HF Frame  
> **Parent Stage:** [`STAGE 16 — Performance & Optimization`](STAGE-16.md)  
> **Previous Milestones:** [`Stage 16.1 — Performance Audit & Baseline Benchmark`](STAGE-16.1.md) (`Audit Complete`), [`Stage 16.2 — Performance Optimization Implementation`](STAGE-16.2.md) (`Approved`)  
> **Version Target:** `0.15.0` (`package.json` — zero schema migrations, zero new npm dependencies)  
> **Date:** `2026-12-29`

---

## 1. Objective

Implement the four P2 optimization areas identified in the Stage 16.1 audit while strictly preserving HF Studio's modular monolith architecture (Node.js `22.24.0`, Express `4.21.2`, EJS `7`, vanilla ES Modules, pure CSS3, SQLite `better-sqlite3` + Drizzle ORM), all approved Stage 16.2 optimizations, DEC-010 stacking/hit-testing, Undo/Redo, Stage 15/15.8/15.9 prototype behavior, ownership isolation, auth/CSRF/Origin checks, strict CSP, and API contracts:

- **P2-A — Layers Panel Virtualization**
- **P2-B — Dirty-Page SQLite Persistence**
- **P2-C — Database Query Consolidation**
- **P2-D — Incremental Inspector and Dropdown DOM Updates**

---

## 2. Approved Stage 16.2 Context

Stage 16.2 is **`Approved`** by the project owner. All Stage 16.2 optimizations remain intact:

- Read-only document tree snapshots (`getReadonlyNodeTree`, `getReadonlyFlatNodeTree`) and revision-aware cache invalidation.
- Component lookup indexing (`findMainComponentById` / `resolveInstanceTreeReadonly`).
- Canvas frustum culling, cached `CanvasPattern` grid, and `WeakMap` text measurement caching.
- Pointer/wheel `rAF` coalescing and incremental SVG overlay pooling.
- Route-scoped CSS, zero-dependency Brotli/gzip compression, safe cache headers, and SSR initial Layers cap (`SSR_INITIAL_LAYERS_LIMIT = 80`) with client hydration.

---

## 3. Audit Summary (Pre-Implementation Findings)

| Area | Pre-16.3 Bottleneck |
| :--- | :--- |
| **P2-A Layers Panel** | Mounted every visible and collapsed DOM row (`1,600`–`2,000` rows), rebuilt full row subtrees on sync, lacked virtual windowing, and capped CSS indentation at depth `6`. |
| **P2-B Persistence** | `saveProjectDocument()` unconditionally ran `DELETE FROM pages WHERE document_id = ?` and re-inserted every page with a per-page foreign-ID check on every document `PUT`. |
| **P2-C Database Queries** | `validateSessionToken()` ran 2 separate Drizzle queries; `hasAnyAdmin()` ran `COUNT(*)` on every authenticated admin/API request; `listTrashOverview()` ran N+1 per-folder `COUNT(*)` queries; `buildFilesViewModel` and `renderSettingsPage` repeated folder/project/trash reads; `apiGetProject` called `serializeDocument()` twice; `adminService` used correlated per-user subqueries; `shareController` cloned node trees on SSR. |
| **P2-D Inspector & Dropdowns** | `dropdown.js` called `listbox.replaceChildren()` on every sync; `inspector.js` resolved `INSTANCE` trees once per property and issued redundant DOM writes; `graphicsInspector.js` and `componentInspector.js` rebuilt option/stop/chip DOM even on drag ticks (`move:update`/`resize:update`/`rotate:update`). |

---

## 4. Phase A — Layers Panel Virtualization

**Files Modified:** `apps/web/public/js/components/layersPanel.js`, `apps/web/public/css/editor.css`

- Single-pass `O(N)` DFS projection backed by `getReadonlyFlatNodeTree` + `getPageRevision` caching (no second source of truth for hierarchy).
- Depth-indexed stacks for `O(1)` parent hidden, locked, and collapsed inheritance plus cached `maskedIdSet`.
- Fixed-height virtual windowing (`LAYER_ROW_HEIGHT = 28`, `LAYER_ROW_GAP = 1`, `LAYER_ROW_STRIDE = 29`, `LAYER_OVERSCAN_ROWS = 8`, `DEFAULT_VIEWPORT_HEIGHT = 560`).
- Direct-child `.layers-virtual-spacer` top and bottom spacer elements (only appended when height > 0, sized via CSSOM `style.height`, never inline HTML `style="..."`).
- Keyed `mountedRowById` row reuse with cached DOM refs and minimal `reconcileChildren` (`insertBefore`/`removeChild` with `replaceChildren` fallback for minimal mocks).
- Dirty-checked class/attr/text/prop setters to avoid redundant DOM writes.
- Active `renamingLayerId` and `dragState.draggedId` rows are pinned in the DOM even when scrolled offscreen.
- `aria-setsize` / `aria-posinset` reflect the full `visibleEntries` collection; keyboard navigation (`ArrowUp`/`ArrowDown`/`Home`/`End`) spans unmounted virtual rows and scrolls them into view.
- Passive `rAF`-coalesced `scroll` listener + `ResizeObserver`, `dragover` edge auto-scroll, engine-based `revealLayer()`, and SSR row adoption when non-truncated.
- Added safe guards when `document.createElement` is unavailable in minimal unit-test DOM harnesses.
- Added `.layers-virtual-spacer`, `flex-shrink: 0` on `.layer-row`, and depth indentation rules `[data-depth="7"]` through `[data-depth="12"]` (`104px`–`174px`) in `editor.css`.
- Exposed `getVirtualStats()` for automated inspection and regression testing.

---

## 5. Phase B — Dirty-Page SQLite Persistence

**Files Modified:** `apps/server/src/services/projectService.js`

- Extracted `resolveRawDocumentByIdentifier` helper and consolidated `saveProjectDocument()` inside `tx.immediate()`.
- Single ownership-scoped document lookup inside the transaction; revision conflict (`HTTP 409`) and ownership isolation preserved.
- Deduplicates `pageOrder` and executes a single batched foreign page ID conflict query (`WHERE id IN (...) AND document_id != ?`) **only** for genuinely new page IDs.
- Server-side canonical diffing (never trusts client-provided dirty-page flags):
  - **Unchanged page:** `0` writes; `created_at` and `updated_at` preserved.
  - **Metadata / order / name / background only change:** targeted `UPDATE` omitting `nodes_json`.
  - **Node payload change:** full page `UPDATE`.
  - **New page:** `INSERT`.
  - **Removed page:** targeted `DELETE ... WHERE document_id = ? AND id IN (...)`.
- Optional `onPersistenceStats` callback for benchmark/test observability.
- Existing API response contracts, FK checks, parameterized SQL, undo/redo, autosave, and transactional rollback on failure remain intact.

---

## 6. Phase C — Database Query Consolidation

**Files Modified:** `apps/server/src/services/authService.js`, `apps/server/src/middleware/auth.js`, `apps/server/src/services/projectService.js`, `apps/server/src/controllers/projectController.js`, `apps/server/src/controllers/shareController.js`, `apps/server/src/services/adminService.js`, `apps/web/routes/webRoutes.js`

- `authService.js`: `hasAnyAdmin()` switched from `COUNT(*)` to `SELECT 1 AS found FROM users WHERE role = 'admin' LIMIT 1`; `validateSessionToken()` consolidated from 2 Drizzle queries into 1 `INNER JOIN` SQLite query.
- `middleware/auth.js`: skipped redundant `hasAnyAdmin()` when `auth?.user?.role === 'admin'` or `req.path.startsWith('/api/')` (only `login.ejs`, `landing.ejs`, and `authController.js` consume `adminExists`).
- `projectService.js`: single `metadata_json` parse in `formatProjectSummary` (with non-enumerable `_ownerShareConfig` when `includeShare: true`) and `listUserProjects`; `listTrashOverview()` accepts optional `allFolders` and replaces N+1 `countSubtreeStats` queries with a single `GROUP BY folder_id` query + memoized subtree walk; added `getTrashCounts()`, `computeProductCountsFromProjects()`, and lightweight `computeUserProductCounts()`; `getProjectById`/`getProjectByCanonicalUuid`/`getProjectByIdentifier` accept `{ includeShare }`; `getProjectForEditor` accepts `{ existingProject, includeShare }`.
- `projectController.js`: `apiGetProject` reuses `payload.serializedDocumentJson.replace(/\\u003c/g, '<')` instead of calling `serializeDocument()` a second time.
- `shareController.js`: both SSR paths switched to `engine.getReadonlyFlatNodeTree` (with `flattenNodeTree` fallback).
- `adminService.js`: `listManagedUsers` and `getManagedUserDetail` replaced correlated per-user subqueries with `LEFT JOIN (... GROUP BY user_id)` aggregates.
- `webRoutes.js`: `buildFilesViewModel` loads folders once (`includeTrashed: true`), reuses `projects` for `productCounts` on unfiltered `view === 'all'`, uses `getTrashCounts` on non-trash routes, and passes `allFolders` to `listTrashOverview`; `renderSettingsPage` reuses `allFoldersWithTrash`, `allProjects`, and `getTrashCounts`; `renderProjectEditor` passes `existingProject: existing, includeShare: true` to `getProjectForEditor`, uses `getReadonlyFlatNodeTree`, and builds `ownerShare` via `buildPublicSharePayload`; `/files/frame/:uuid` passes `{ includeShare: true }`.
- Zero broad persistent caching of mutable user data; all reuse is strictly request-scoped.

---

## 7. Phase D — Incremental Inspector & Dropdown DOM Updates

**Files Modified:** `packages/editor-core/src/properties/propertyOperations.js`, `packages/editor-core/src/index.js`, `apps/web/public/js/core/app.js`, `apps/web/public/js/components/dropdown.js`, `apps/web/public/js/components/colorPicker.js`, `apps/web/public/js/components/inspector.js`, `apps/web/public/js/components/graphicsInspector.js`, `apps/web/public/js/components/componentInspector.js`, `apps/web/public/js/components/prototypePanel.js`

- Added and exported batch `getSharedPropertyStates(nodes, props, documentEngine)` in `editor-core`, resolving `INSTANCE` trees (`resolveInstanceTreeReadonly`, fallback `resolveInstanceTree`) and effective lock status once per node across all requested properties. Wired into `app.js` and `inspector.js`.
- `dropdown.js`: replaced destructive `listbox.replaceChildren()` with in-place `optionNodes` reuse/reconciliation, dirty-checked attr/text/class writes, and an `isSyncing` `MutationObserver` re-entrancy guard.
- `colorPicker.js`: dirty-checked all DOM writes in `setColorControlValue`.
- `inspector.js`: added dirty-checked DOM helpers (`toggleClass`, `setHiddenIfChanged`, `setDisabledIfChanged`, `setTextIfChanged`, `setInputValueIfChanged`, `setAttrIfChanged`), used `getSharedPropertyStates` (with fallback), and skipped redundant `syncCustomSelect` calls when select state is unchanged.
- `graphicsInspector.js`: cached `lastAssetSelectSig` in `populateAssetSelect`, pooled/reused gradient stop rows in place (using live `activeStopTargetIds` ref so listeners never go stale and focused inputs remain intact), and skipped drag ticks (`move:update`/`resize:update`/`rotate:update`) on `selection:changed`.
- `componentInspector.js`: cached `targetSelect.dataset.optionsSig`, reused override chips in place via `chip._overrideTarget`, and skipped drag ticks on `selection:changed`.
- `prototypePanel.js`: skipped drag ticks on `selection:changed`.

---

## 8. Benchmark Methodology & Measurement Types

- **Harness:** `scripts/bench-stage16-3.js` running on Node.js `22.24.0` against isolated temporary SQLite databases (`storage/hf-studio.db` untouched).
- **Automated / Synthetic Measurements (below):** Executed directly via Node.js mock DOM (Layers/Inspector/Dropdown) and live localhost Express HTTP + SQLite query instrumentation (Persistence/Routes).
- **Real Browser Measurements (`FPS`, `LCP`, `TTI`, real GPU/paint cost, real browser heap):** **`Unavailable`** — no Chromium or Playwright binary is installed in this environment.
- **Manual Visual Verification:** **`Pending`** owner review.
- **Historical Caveat (Route Query Proxy):** In the `BEFORE` run, `drizzle-orm/better-sqlite3` queries inside the old 2-query `validateSessionToken()` could bypass the test harness `Proxy` wrapping `run`/`get`/`all` on `sqlite.prepare`. The `AFTER` implementation executes a direct `sqlite.prepare` `INNER JOIN` whose 1 query **is** counted accurately. Consequently, real `BEFORE` totals for `adminUsers` and `apiGetProject` were higher by 2 queries (4 -> 2 for `adminUsers`, 6 -> 4 for `apiGetProject`).

---

## 9. Benchmark Results (`BEFORE` -> `AFTER`)

### 9.1 Layers Panel (Mock DOM, Automated)

| Dataset | Nodes | Init (ms) | Mounted Rows | Nodes Created | Toggle Pair (ms) | Scroll 5× (ms) | Reveal (ms) | Sync 10× (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 20 | `7.52` → `7.26` | `20` → `20` | `280` → `282` | `3.15` → `1.06` | `0.09` → `1.01` | `2.21` → `0.48` | `15.83` → `5.29` |
| `medium` | 275 | `90.2` → `6.31` | `275` → `28` (-89.8%) | `3625` → `372` (-89.7%) | `64.27` → `6.19` | `0.25` → `20.59` *(36 mounted)* | `29.07` → `10.01` | `278.23` → `5.95` (-97.9%) |
| `large` | 1600 | `509.21` → `29.51` (-94.2%) | `1600` → `28` (-98.25%) | `21000` → `370` (-98.24%) | `313.8` → `9.04` (-97.1%) | `0.01` → `24.98` *(36 mounted)* | `183.89` → `5.21` (-97.2%) | `1593.86` → `16.07` (-99.0%) |
| `deep` | 250 | `1073.5` → `7.42` (-99.3%) | `250` → `28` (-88.8%) | `3748` → `422` (-88.7%) | `1969.33` → `3.91` (-99.8%) | `0.02` → `35.49` *(36 mounted)* | `1000.37` → `5.6` (-99.4%) | `10196.61` → `71.71` (-99.3%) |
| `siblings` | 2000 | `616.45` → `40.08` (-93.5%) | `2000` → `28` (-98.6%) | `26000` → `366` (-98.6%) | `0.26` → `0.15` | `0.02` → `15.75` *(36 mounted)* | `180.12` → `6.39` (-96.5%) | `1464.93` → `24.49` (-98.3%) |

*Note: `scroll5` increases in mock DOM because virtualized windowing mounts/unmounts rows entering/leaving the viewport instead of doing a no-op scroll over 1,600–2,000 already-mounted DOM nodes; mounted rows remain capped at `36` during scrolling.*

### 9.2 Dirty-Page SQLite Persistence (20-Page, 1,000-Node Document)

| Scenario | Total Queries | `insertPage` | `updatePage` | `deletePage` | `selectPageOwner` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `editOnePageOf20` | `45` → `4` | `20` → `0` | `0` → `1` | `1` → `0` | `20` → `0` |
| `saveUnchanged20Pages` | `45` → `3` | `20` → `0` | `0` → `0` | `1` → `0` | `20` → `0` |
| `reorder2Of20Pages` | `45` → `5` | `20` → `0` | `0` → `2` *(metadata-only)* | `1` → `0` | `20` → `0` |
| `insertOnePageInto20` | `47` → `5` | `21` → `1` | `0` → `0` | `1` → `0` | `21` → `1` |
| `deleteOnePageFrom21` | `45` → `4` | `20` → `0` | `0` → `0` | `1` → `1` | `20` → `0` |
| `httpPutUnchanged20Pages` *(HTTP 200)* | `46` → `4` | `20` → `0` | `0` → `0` | `1` → `0` | `20` → `0` |

### 9.3 Server Route Queries (Live Localhost HTTP, Isolated DB)

| Route | HTTP | Queries (`BEFORE` → `AFTER`) | Latency (ms) | Notes |
| :--- | ---: | ---: | ---: | :--- |
| `GET /files` | `200` | `9` → `4` | `52.68` → `49.33` | Reuses folders, active projects, `getTrashCounts` |
| `GET /files/settings` | `200` | `5` → `4` | `15.55` → `12.99` | Reuses folders, projects, `getTrashCounts` |
| `GET /files?view=trash` | `200` | `8` → `5` | `22.82` → `17.88` | Grouped trash aggregate eliminates N+1 |
| `GET /admin/users` | `200` | `2*` → `2` | `11.73` → `10.28` | *Real before was `4` (Drizzle proxy under-count)* |
| `GET /files/frame/:uuid` | `200` | `11` → `9` | `157.05` → `137.16` | Passes `existingProject`, `includeShare: true`, readonly tree |
| `GET /api/projects/:slug` | `200` | `4*` → `4` | `77.52` → `63.19` | *Real before was `6` (Drizzle proxy under-count)*; single `serializeDocument()` |

### 9.4 Inspector & Dropdown DOM Updates (Mock DOM, Automated)

| Scenario | Latency (ms) | Created | Removed | Subtree Replacements | Attr Writes | Class Toggles | Text Writes | Value Writes |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `selectionSwitch20` | `18.52` → `5.14` | `960` → `0` | `240` → `0` | `20` → `0` | `2920` → `9` | `880` → `19` | `260` → `1` | `280` → `46` |
| `multiSelectPropUpdate30` | `193.29` → `26.8` (-86.1%) | `1440` → `0` | `360` → `0` | `30` → `0` | `4380` → `0` | `1320` → `0` | `390` → `0` | `420` → `0` |
| `redundantDropdownSync50` | `18.09` → `1.16` (-93.6%) | `2400` → `0` | `600` → `0` | `50` → `0` | `6650` → `0` | `150` → `0` | `650` → `0` | `0` → `0` |

---

## 10. Regression & Security Test Matrix

| Check | Command / File | Result |
| :--- | :--- | :--- |
| Stage 16.3 Suite | `tests/stage16-3-virtualization-persistence.test.js` | **`6/6 PASS`** — covers P2-A 1,600-node virtualization/ARIA/scroll/reveal, P2-A inline rename pinning/visibility/lock/Home/End/drag-and-drop, P2-B dirty-page diff/timestamps/reorder/insert/delete/409/rollback/ownership/spoofed `dirtyPageIds`/HTTP PUT, P2-C 1-query session JOIN/constant trash query count/route budgets/single-serialize API/user isolation (`404`), P2-D batched `getSharedPropertyStates` single `INSTANCE` resolution, and P2-D dropdown reuse + Inspector focus preservation |
| Full Regression Suite | `npm test` | **`263/263 PASS`, `0` fail** (`36,385.78 ms`) |
| Build & Syntax Lint | `compile_applet` + `lint_applet` | **Build succeeded; `208` JS modules syntax verified** |
| Updated Legacy Test Assertions | `tests/stage16-2-performance.test.js:519` & `tests/layers-panel.test.js:510-528` | Updated from pre-virtualization DOM-row-retention assertions (asserting all `120` rows mounted / collapsed descendants CSS-hidden) to verify actual DOM row reduction (`totalVisibleRows === 120` & mounted `< 120`; collapsed descendants unmounted while preserving selection and collapsed state) |
| CSP / DOM Safety Scan | Modified client modules | `NO_UNSAFE_DOM_SINKS`, `NO_INLINE_HANDLERS_OR_STYLES` |

---

## 11. Security & Integrity Verification

- **Strict Server-Side Persistence Authority:** `saveProjectDocument()` ignores client dirty-page claims and computes page diffs strictly against trusted SQLite rows inside `tx.immediate()`.
- **Ownership & Cross-User Isolation:** Verified inside both transactional page persistence (foreign page IDs rejected and rolled back) and consolidated read/API paths (cross-user API fetch returns `404`; workspace lists exclude other users' records).
- **CSP & Safe DOM Writes:** All virtual spacers use CSSOM `style.height` rather than HTML `style="..."` attributes; no `innerHTML`, `outerHTML`, `eval`, `new Function`, or inline event handlers were introduced in modified UI modules.
- **Session & Route Guard Integrity:** `validateSessionToken()` enforces the same active/non-expired session and user checks in a single parameterized `INNER JOIN`; `hasAnyAdmin()` skipping applies only to authenticated admins and `/api/*` paths.

---

## 12. Database Health (`storage/hf-studio.db` Untouched)

- `npm run db:check`: **`healthy: true`**, `SQLite 3.54.1`, `journalMode: "wal"`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `documents: 1`, `pages: 1`, `users: 1`, `audit_logs: 5`, `user_sessions: 1`, `invalidCount: 0` across all JSON checks.
- `npx drizzle-kit check`: **`Everything's fine`**.

---

## 13. Known Limitations

- Real browser rendering metrics (`FPS`, `LCP`, `TTI`, paint/compositor cost, GPU usage, and live browser JS heap) are **`Unavailable`** in this container (no Chromium/Playwright).
- Fixed row height (`28px` + `1px` gap = `29px` stride) assumes uniform layer row height; variable-height rows are not needed or supported in the current UI3 layout.
- Visual indentation CSS caps at `data-depth="12"` (`174px`).

---

## 14. Manual Visual Verification Checklist (`Pending`)

1. Open a large document (`1,000+` layers) and confirm smooth scrolling, spacer sizing, selection highlight, and no clipping/flicker.
2. Expand/collapse nested groups and confirm scroll position does not jump unexpectedly and indentation remains aligned up to depth 12.
3. Start inline rename on a row, scroll far away and back, press Enter/Escape, and verify the input stays stable.
4. Drag and drop layers across short and long distances (including edge auto-scroll) and verify DEC-010 paint order and Inspector sync.
5. Verify `Home`/`End`/`ArrowUp`/`ArrowDown` keyboard navigation, visibility/lock buttons, context menus, and cross-page search/`revealLayer()`.
6. Switch selections (single, multi, mixed) and tweak numeric, fill/stroke, gradient stops, typography, and component override controls to confirm UI3 styling, active input focus, dropdown Escape/outside-click dismissal, and Undo/Redo.
7. Edit one page, reorder pages, insert/delete a page, and verify autosave/reload and conflict handling (`409`).
8. Verify `/files`, `/files?view=trash`, `/files/settings`, `/admin/users`, and `/share/*` render identically with expected counts and access restrictions.

---

**Stage 16.3 Status:** `Implementation Complete — Manual Visual Verification Pending`
