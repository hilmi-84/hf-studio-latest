# Stage 16.1 — Performance Audit & Baseline Benchmark

> **Status:** `Audit Complete — Zero Runtime Code Modified`  
> **Parent Stage:** [`Stage 16 — Performance & Optimization`](STAGE-16.md) (`In Progress — 16.1 Audit Complete`)  
> **Milestone:** `16.1`  
> **Project / Product:** HF Studio / HF Frame  
> **Package Version:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Recommended Next Milestone:** `Stage 16.2 — Performance Optimization Implementation`  
> **Baseline Verification:** `npm test` **`252/252` PASS** (`34,471.60 ms`), `npm run lint` PASS (`203` JS modules), `compile_applet` PASS, `npm run db:check` `healthy: true` (`SQLite 3.54.1`), `npx drizzle-kit check` PASS

---

## 1. Overview and Status

Milestone **16.1** establishes a comprehensive, evidence-based performance audit and reproducible baseline benchmark across the **HF Studio** platform and **HF Frame** editor prior to implementing optimizations in Stage 16.2+.

Key audit guarantees:
- **Zero runtime code modified**: Zero edits to `/apps/**`, `/packages/**`, `/database/**`, `package.json`, or runtime configuration.
- **Evidence-only reporting**: Every bottleneck cites exact source files, line numbers, functions, and measured benchmark statistics where available; browser paint/TTI/GPU FPS metrics that require Chromium are explicitly flagged as **Unavailable**.
- **Stage 15 preserved**: Stages `15`, `15.8`, and `15.9` remain `Implementation Complete — Manual Visual Verification Pending`.

---

## 2. Parent Stage 16

Milestone **16.1** is the foundational diagnostic phase of **[Stage 16 — Performance & Optimization](STAGE-16.md)**:
- Feeds prioritized optimization work items into **Stage 16.2 — Performance Optimization Implementation** without prematurely refactoring code or introducing dependencies.
- Honors fixed stack constraints: **Node.js `22.24.0`**, **Express 4**, **EJS 7**, **Vanilla JavaScript ES Modules**, **Pure CSS3**, and **SQLite (`better-sqlite3`) + Drizzle ORM**.
- Requires every subsequent Stage 16 optimization to preserve auth, RBAC, ownership isolation, CSRF/Origin checks, strict CSP, Undo/Redo correctness, prototype fidelity, and export/share behavior.

---

## 3. Existing Architecture

HF Studio / HF Frame operates as a single-process modular monolith (`node server.js`, port `3000`):

- **Backend (`apps/server/src/`)**: Express `4.21.2` (`app.js`), security/auth middleware (`middleware/auth.js`, `middleware/rateLimit.js`), REST controllers (`controllers/*`), transactional business services (`services/{projectService,workspaceService,shareService,authService,assetService,thumbnailService}.js`), and SQLite via `better-sqlite3` `13.2.0` + Drizzle ORM `0.45.4` (`database/client.js`, WAL mode, `foreign_keys = ON`).
- **SSR & Client Shell (`apps/web/`)**: EJS `7.0.2` templates (`views/layouts/head.ejs`, `views/pages/*`, `views/partials/*`, `views/components/*`) loading modular Vanilla CSS3 (`/static/css/*`) and native browser ES modules (`/static/js/*` + `/packages/*/src/*`).
- **Shared Pure Engines (`packages/`)**:
  - `@hf-fig/document-engine` (`packages/document-engine/src/`): Normalized document/page/node store (`Map`s), `structuredClone`-based `cloneValue`, virtual component/instance resolver (`components.js`), JSON serialization.
  - `@hf-fig/canvas-engine` (`packages/canvas-engine/src/`): Canvas 2D renderer, camera, DPR viewport, rAF scheduler, adaptive grid, clipping, thumbnail renderer, and front-to-back (`DEC-010`) hit-testing.
  - `@hf-fig/editor-core` (`packages/editor-core/src/`): Selection engine, move/resize/rotate/endpoint ops, Layers helpers, Properties ops, Graphics ops, Search, Export, Prototype ops, and transactional History (`history/`).
  - `@hf-fig/graphics-engine` & `@hf-fig/text-engine`: Planar booleans, Bézier paths, gradient/image fills, sibling masking, and text layout/wrapping with LRU cache.

---

## 4. Audit Scope

### Core Subsystems & Files Inspected
- **Canvas & Document Engines**: `packages/canvas-engine/src/{canvasEngine,renderer,renderScheduler,pageRenderer,nodeRenderer,shapeRenderer,gridRenderer,hitTest,viewport,camera,styleResolver,clipping,thumbnailRenderer}.js`, `packages/document-engine/src/{engine,constants,components,serialization}.js`, `packages/text-engine/src/{textLayout,textMetrics}.js`.
- **Editor Interaction, History & UI Controllers**: `packages/editor-core/src/selection/{selectionEngine,moveOperation,resizeOperation,selectionOperations,selectionBounds}.js`, `packages/editor-core/src/history/{historyManager,historySnapshots}.js`, `apps/web/public/js/editor/{viewport,pan,zoom,selectionOverlay,vectorOverlay,imageCache}.js`, `apps/web/public/js/core/{app,autosave,state,thumbnailGenerator,keyboard,workspaceLayout}.js`, `apps/web/public/js/components/{layersPanel,inspector,graphicsInspector,componentInspector,sidebar,pagesPanel,dropdown}.js`.
- **Prototype System**: `packages/editor-core/src/prototype/prototypeOperations.js`, `apps/web/public/js/editor/{prototypeOverlay,prototypePreview}.js`, `apps/web/public/js/pages/prototypePlayer.js`, `apps/web/public/js/components/prototypePanel.js`.
- **Application-Wide Server, Views, Delivery & DB**: `apps/server/src/{app,index,config/env}.js`, `apps/server/src/database/client.js`, `apps/server/src/middleware/auth.js`, `apps/server/src/controllers/{projectController,shareController,exportController,thumbnailController,assetController}.js`, `apps/server/src/services/{projectService,workspaceService,authService,shareService}.js`, `apps/server/src/routes/apiRoutes.js`, `apps/web/routes/webRoutes.js`, `apps/web/views/layouts/head.ejs`, `apps/web/views/pages/{index,prototype-player}.ejs`, `apps/web/public/css/site.css`, `database/schema/index.js`, `database/migrations/0003_stage11_persistence_indexes.sql`.

---

## 5. Benchmark Environment

| Parameter | Measured Environment Value |
| :--- | :--- |
| **Runtime** | Node.js `v22.24.0` (`npm 10.9.9`) |
| **OS / Kernel** | `Linux localhost 4.19.0-gvisor x86_64` (containerized sandbox) |
| **CPU / Memory** | `4` vCPUs, `4,096 MB` RAM (`3,600 MB` free), `0 MB` Swap |
| **SQLite Engine** | `SQLite 3.54.1` via `better-sqlite3 13.2.0` (`WAL`, `foreign_keys = ON`, `busy_timeout = 5000`) |
| **Benchmark Process Memory** | Node benchmark RSS: `124.22 MB`, Heap Used: `43.25 MB`, Heap Total: `71.09 MB` |
| **Isolation Method** | Isolated temporary SQLite DB + Express ephemeral port (`127.0.0.1:0` via `tests/helpers/testServer.js`); production `/app/applet/storage/hf-studio.db` remained untouched |
| **Browser Engine** | **None installed** (`which chromium chromium-browser google-chrome playwright` returned empty) |

> **Measurement vs Estimate Policy**: All timing tables in Sections 7–10 record **actual measured Node.js / Express / SQLite executions** (`performance.now()`, warmup + `N` iterations, median & p95). Browser-only metrics (First Contentful Paint, Time to Interactive, GPU Canvas 2D composite frame time, DOM reflow/paint time, and client JS heap) are explicitly marked **`Unavailable`** because no Chromium/Playwright runtime is installed in this environment.

---

## 6. Benchmark Scenarios

| Scenario Tier | Frames | Total Nodes | Components | Instances | Text Nodes | Prototype Interactions | Prototype Flows | Serialized JSON Size |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Small Document** | `2` | `20` | `1` | `2` | `2` | `2` | `2` | `14,399` bytes (`14.1 KB`) |
| **Medium Document** | `25` | `275` | `5` | `15` | `10` | `40` | `5` | `184,782` bytes (`180.5 KB`) |
| **Large Document** | `100` | `1,590` | `15` | `60` | `30` | `200` | `5` | `1,033,155` bytes (`1,008.9 KB`) |

Additional system scenarios:
- **Canvas Engine Isolation Method**: `createCanvasEngine()` driven with a `1280×800` viewport (`DPR = 1`) and a zero-latency counting `Proxy` Canvas 2D context to measure pure JS traversal, cloning, layout calculation, and Canvas 2D API call counts independently of GPU rasterization.
- **Workspace Listing Scenario**: `/files` rendered cleanly against `50` documents (`3` synthetic tiers + `47` standard docs) and `10` folders owned by an authenticated user.
- **Static Delivery & Module Dependency Trace**: Recursive static AST/regex trace of ES module `import` edges from browser entrypoints (`app.js`, `prototypePlayer.js`, `files.js`, `landing.js`) plus exact byte totals of `<link>` stylesheets and inline `<svg>` sprites.

---

## 7. Baseline Measurements

### 7.1 Asset Delivery & Module Footprint *(Measured Static Analysis + HTTP Headers)*

| Entrypoint / Surface | Requests / Files | Uncompressed Total Bytes | Compression / Cache Headers |
| :--- | :--- | ---: | :--- |
| **HF Frame Editor JS (`app.js` closure)** | **`111` ES modules** | `1,326,596` bytes (`1,295.5 KB`) | Unbundled HTTP/1.1 ESM; `content-encoding: null`; `Cache-Control: public, max-age=0` |
| **Shared Head Bootstrap JS (`urlCleanup.js` + `dropdownBootstrap.js`)** | `2` ES modules | `1,719` bytes (`1,224` + `495`) | Loaded on every non-landing route |
| **Standalone Prototype Player JS (`prototypePlayer.js` closure)** | **`74` ES modules** | `792,633` bytes (`774.1 KB`) | Same unbundled delivery & `max-age=0` |
| **Files Workspace JS (`files.js` closure)** | `3` ES modules | `173,167` bytes (`169.1 KB`) | Same unbundled delivery & `max-age=0` |
| **Public Landing JS (`landing.js`)** | `1` ES module | `3,987` bytes (`3.9 KB`) | Cleanly isolated |
| **Non-Landing CSS (`head.ejs` synchronous `<link>`s)** | **`18` CSS files** | `205,093` bytes (`200.3 KB`) | Includes `97,703`-byte `editor.css` & `58,252`-byte `site.css` on **all** non-landing routes |
| **Landing CSS (`head.ejs` with `isLanding: true`)** | `4` CSS files | `29,236` bytes (`28.5 KB`) | Isolated (`landing.css` = `23,186` bytes) |
| **Inline SVG Sprite (`svg-sprite.ejs`)** | Inlined in HTML | `8,775` bytes (`8.6 KB`) | Duplicated per HTML document load (not cacheable separately) |

### 7.2 Document Engine, Canvas Engine, Selection, History & Prototype CPU Benchmarks *(Measured)*

| Operation *(Iterations)* | Small (`20` nodes) Median / P95 | Medium (`275` nodes) Median / P95 | Large (`1,590` nodes) Median / P95 | Notes |
| :--- | ---: | ---: | ---: | :--- |
| **`deserializeDocument()`** *(20 / 20 / 12)* | `1.590 ms` / `11.440 ms` | `16.846 ms` / `27.972 ms` | **`84.176 ms` / `104.499 ms`** | Parses & validates full tree |
| **`serializeDocument()`** *(20 / 20 / 12)* | `0.557 ms` / `0.856 ms` | `5.678 ms` / `11.578 ms` | **`24.914 ms` / `26.754 ms`** | Clones & validates before stringify |
| **`getNodeTree(pageId)`** *(20)* | `0.213 ms` / `0.386 ms` | `2.941 ms` / `4.894 ms` | **`18.270 ms` / `21.672 ms`** | Deep-clones all nodes on page (`structuredClone`) |
| **`flattenNodeTree(pageId)`** *(20)* | `0.238 ms` / `0.730 ms` | `2.864 ms` / `7.309 ms` | **`17.415 ms` / `26.262 ms`** | Calls `getNodeTree()` internally |
| **Canvas `renderNow()` (Mock 2D JS CPU)** *(15 / 15 / 10)* | `1.382 ms` / `3.577 ms` | `5.166 ms` / `7.435 ms` | **`32.960 ms` / `71.590 ms`** | Single frame JS cost (`>32 ms` misses 30 FPS even before GPU!) |
| **Canvas 2D API calls per frame** *(Counting Proxy)* | **`2,620` calls** | **`4,882` calls** | **`15,479` calls** | Small includes ~2.4K grid dot `fillRect`/`fillStyle` ops |
| **60-Frame Pan Loop (`camera.panBy` + `renderNow`)** *(3)* | `69.364 ms` / `81.901 ms` | `295.194 ms` / `313.962 ms` | **`1,805.997 ms` / `1,861.733 ms`** | ~33 FPS theoretical JS ceiling on Large without GPU/DOM |
| **`selectionEngine.select()` toggle** *(25)* | `0.149 ms` / `0.463 ms` | `0.136 ms` / `0.167 ms` | `0.130 ms` / `0.146 ms` | Pure state change; excludes browser UI sync |
| **`selectNodesInMarquee()`** *(20)* | `0.254 ms` / `0.447 ms` | `3.180 ms` / `4.059 ms` | **`18.607 ms` / `25.207 ms`** | Calls `getNodeTree` + full intersection scan |
| **50-Tick Frame Move (`startMove` + 50 `updateMove` + cancel)** *(10)* | `14.712 ms` / `35.306 ms` | `15.596 ms` / `19.795 ms` | **`20.947 ms` / `25.840 ms`** | Excludes synchronous DOM overlay/canvas redraws |
| **50-Tick Frame Resize (`startResize` + 50 `updateResize` + cancel)** *(10)* | `4.356 ms` / `6.544 ms` | `4.476 ms` / `6.289 ms` | `3.654 ms` / `3.892 ms` | Pure geometry math per tick; excludes render/overlays |
| **`hitTestPage()` (Single point)** *(25)* | `0.428 ms` / `0.557 ms` | `3.399 ms` / `4.316 ms` | **`18.459 ms` / `22.067 ms`** | Dominated by `getNodeTree()` clone + `O(N)` scan |
| **Simulated Prototype Preview Hover (4× branch hit-tests / move)** *(20)* | `1.240 ms` / `1.835 ms` | `12.575 ms` / `20.221 ms` | **`78.474 ms` / `101.830 ms`** | Matches `prototypePreview.js:584-590` calling `findInteractiveNodeForTrigger` 4× per `pointermove` |
| **`collectPagePrototypeConnections()` + Bezier Curves** *(20)* | `0.302 ms` / `0.656 ms` | `3.677 ms` / `6.717 ms` | **`22.471 ms` / `30.498 ms`** | Runs inside `prototypeOverlay.render()` on every `camera.onChange` |
| **`listPageFrames()`** *(20)* | `0.033 ms` / `0.096 ms` | `0.291 ms` / `0.539 ms` | `1.130 ms` / `1.225 ms` | Runs inside `prototypeOverlay` `pointermove` hover tracking |
| **`computeFrameScrollBounds()` (2/4/8 overflow children)** *(25)* | `0.134 ms` / `0.473 ms` | `0.123 ms` / `0.147 ms` | `0.175 ms` / `0.224 ms` | Clones per-child subtree via `engine.getNode()` |
| **`resolvePreviewFlows()`** *(20)* | `0.032 ms` / `0.126 ms` | `0.064 ms` / `0.088 ms` | `0.064 ms` / `0.080 ms` | Fast for 5 flows (`getDocumentFlows`) |
| **History Record + `undo()` + `redo()` (1 node move)** *(20)* | `0.213 ms` / `0.640 ms` | `0.180 ms` / `0.452 ms` | `0.174 ms` / `0.216 ms` | `O(changedNodes)` for node patches; DOM listeners excluded |

### 7.3 Express SSR, API & SQLite Benchmarks *(Measured Over Local Loopback `127.0.0.1`)*

| Endpoint / Query *(Iterations)* | Response Payload Size | Median Latency | P95 Latency | Notes / Query Plan |
| :--- | ---: | ---: | ---: | :--- |
| `GET /api/health` *(20)* | ~`400` bytes | `2.433 ms` | `3.913 ms` | Runs `SELECT COUNT(*)` admin check + `db:check` probe |
| `GET /` (Guest Landing SSR) *(15)* | ~`18 KB` | `5.323 ms` | `7.956 ms` | Lightweight |
| `GET /files` (`50` projects, `10` folders) *(15)* | `232,095` bytes (`226.7 KB`) | `22.156 ms` | `28.194 ms` | Queries all projects twice (`computeUserProductCounts` + `listUserProjects`) + correlated subqueries |
| `GET /files/frame/:uuid` (Small SSR) *(10)* | `171,918` bytes (`167.9 KB`) | `39.503 ms` | `50.963 ms` | Embeds SVG sprite + JSON + SSR layers + 12+ inspector partials |
| `GET /files/frame/:uuid` (Medium SSR) *(10)* | `810,763` bytes (`791.8 KB`) | `64.428 ms` | `74.554 ms` | SSR layer markup bloat begins |
| `GET /files/frame/:uuid` (Large SSR) *(10)* | **`4,061,312` bytes (`3.87 MB`)** | **`224.932 ms`** | **`246.439 ms`** | **4× payload amplification**: `1.03 MB` JSON + ~`2.9 MB` SSR `<li>` layers HTML! |
| `GET /share/proto/:uuid` (Small Player SSR) *(10)* | `31,564` bytes (`30.8 KB`) | `5.815 ms` | `7.513 ms` | Embeds JSON snapshot directly |
| `GET /share/proto/:uuid` (Medium Player SSR) *(10)* | `201,953` bytes (`197.2 KB`) | `18.755 ms` | `24.067 ms` | Embeds JSON snapshot directly |
| `GET /share/proto/:uuid` (Large Player SSR) *(10)* | **`1,050,318` bytes (`1.00 MB`)** | **`78.165 ms`** | **`100.707 ms`** | No SSR layers bloat, still full JSON serialized synchronously |
| `GET /api/projects/:slug` (Small / Med / Large) *(10)* | `14 KB` / `180 KB` / `1,009 KB` | `5.280` / `21.402` / **`102.760 ms`** | `6.034` / `34.494` / **`127.795 ms`** | Rebuilds full `DocumentEngine`, re-serializes string, `JSON.parse()`, then `res.json()` re-stringifies |
| `PUT /api/projects/:slug/document` (Small / Med / Large) *(8)* | `14 KB` / `180 KB` / `1,009 KB` | `7.118` / `32.654` / **`195.190 ms`** | `8.730` / `46.833` / **`201.384 ms`** | Double `validateSerializedDocument` + `deserializeDocument` + `DELETE FROM pages` + re-insert all pages |
| Raw SQLite `SELECT id FROM users WHERE role = 'admin' LIMIT 1` *(50)* | Row scalar | `0.039 ms` | `0.119 ms` | `SEARCH users USING INDEX users_role_idx (role=?)` (fast per query, executed on *every* non-static HTTP request via `attachAuthContext`) |

### 7.4 Explicitly Unavailable Browser-Side Metrics

| Metric Category | Availability Status | Reason Unavailable in Current Environment |
| :--- | :--- | :--- |
| **Time to First Byte (browser) / FCP / LCP / TTI** | **`Unavailable`** | No Chromium / Playwright binary available inside sandbox container |
| **Browser ES Module Parse & Network Waterfall (111 files)** | **`Unavailable`** *(static module count/bytes measured instead)* | Requires real browser HTTP/1.1 6-connection scheduler |
| **Canvas 2D GPU Rasterization & Compositor FPS** | **`Unavailable`** *(pure JS CPU & mock ctx call volume measured instead)* | Requires hardware/software Skia 2D canvas context |
| **Live DOM Reflow, Paint & Composite ms (`layersPanel`, `rulers`, `prototypeOverlay`, `dropdown`)** | **`Unavailable`** | Requires browser Blink layout/paint pipeline (`chrome.tracing` / PerformanceObserver) |
| **Client Browser JS Heap & Detached DOM Node Leaks** | **`Unavailable`** | Requires DevTools Heap Snapshot / `performance.measureUserAgentSpecificMemory()` |

---

## 8. Canvas Performance Findings

### C1. Systemic `structuredClone` (`getNodeTree`) on Every Render Frame and Hit-Test
- **Files**: `packages/document-engine/src/constants.js:111-116`, `packages/document-engine/src/engine.js:1287-1337`, `packages/canvas-engine/src/renderer.js:82-84`, `packages/canvas-engine/src/hitTest.js:214`.
- **Finding**: `renderer.js` calls `documentEngine.getDocument()`, `documentEngine.getPage()`, and `documentEngine.getNodeTree(activePage.id)` on **every single `renderFrame()`**. `getNodeTree()` recursively deep-clones every node in the active page via `structuredClone` and constructs a fresh `ancestors` array for every node. `flattenNodeTree()` calls `getNodeTree()` redundantly.
- **Measured Impact**: `getNodeTree()` consumes **`18.270 ms` median** on Large (`1,590` nodes) — **55.4% of total `renderFrame` JS CPU (`32.960 ms`)** — even when zero nodes changed.

### C2. O(N) Component Lookup & Per-Frame Instance Subtree Expansion
- **Files**: `packages/canvas-engine/src/pageRenderer.js:91`, `packages/canvas-engine/src/nodeRenderer.js:36-38`, `packages/document-engine/src/components.js:175-188, 417`.
- **Finding**: Every frame runs `expandTreeInstances(tree, documentEngine)` (`pageRenderer.js:91`), and `resolveInstanceTreeInStore()` calls `findMainComponentByIdInStore()`, which **linearly scans every node in `store.nodesById.values()`** per `INSTANCE` (and nested instances) because `store` lacks a `(documentId, componentId) -> nodeId` index map. Furthermore, component children are cloned and override-merged on every single frame with zero memoization against document revision/version.

### C3. Zero Viewport Frustum Culling & Uncached Canvas 2D Subsystems
- **Files**: `packages/canvas-engine/src/pageRenderer.js`, `packages/canvas-engine/src/nodeRenderer.js`, `packages/canvas-engine/src/gridRenderer.js:60-74`, `packages/canvas-engine/src/shapeRenderer.js:543-587`.
- **Finding**:
  1. **No Frustum Culling**: `pageRenderer.js` and `nodeRenderer.js` traverse and render all visible branches/nodes and draw root frame labels even when far outside `getVisibleDocumentBounds()`. On Large (`100` frames, `1,590` nodes), every pan step issues **`15,479` Canvas 2D calls**, limiting 60-frame CPU loop throughput to **`1,805.997 ms`** even with a no-op mock context.
  2. **Uncached Dot Grid (`gridRenderer.js:60-74`)**: Nested row/column loops set `ctx.fillStyle` and invoke `ctx.fillRect()` individually for every grid intersection point (~2,400 calls even on a 20-node document!). Using a `CanvasPattern` tile or single `Path2D` reduces grid draw calls from ~2,400 to `1–2`.
  3. **Per-Frame Text Measurer Allocation (`shapeRenderer.js:543-544`)**: Instantiates `createCanvasTextMeasurer(ctx)` (keyed by static `'canvas-2d'` ignoring active font load state) and clones `{ ...node, text: textData }` per text node per frame. Non-zero `letterSpacing` measures character-by-character on every paint.

### C4. Synchronous `pointermove` Mutation & Full DOM Overlay Thrashing During Pan/Zoom/Drag
- **Files**: `apps/web/public/js/editor/viewport.js:65-100, 350-393, 897-911, 1230-1244`, `apps/web/public/js/editor/selectionOverlay.js:85-109, 126-191`, `apps/web/public/js/editor/vectorOverlay.js:298-328`, `packages/editor-core/src/selection/{moveOperation.js:54-63, selectionOperations.js:148-157, selectionEngine.js:110}`.
- **Finding**:
  - `viewport.js` executes `selectionEngine.updateMove/Resize/Rotate/Endpoint` synchronously on every `pointermove` event without coalescing multiple high-frequency events (120–240 Hz mice) to one update per `requestAnimationFrame`.
  - Every drag tick calls `applyReconcileSelection()` which re-clones all selected nodes, recomputes bounds, diffs bounds via **`JSON.stringify(prevBounds) !== JSON.stringify(nextBounds)`**, and deep-clones selection state via `structuredClone`.
  - `camera.onChange(syncAllOverlays)` triggers full DOM tear-down and rebuild on **every pan/zoom/drag frame**:
    - `renderRulerTicks()` (`viewport.js:65-100`) calls `replaceChildren()` on both horizontal and vertical rulers, recreating dozens of `<span>` tick elements.
    - `selectionOverlay.js` calls `membersLayer.replaceChildren()`, queries `getBoundingClientRect()`, and reassigns SVG cursor strings across 9 handles every frame.
    - `vectorOverlay.js` calls `svgEl.replaceChildren()` on every camera change while editing vectors.

### C5. Unvirtualized Layers Tree & Full Inspector/Dropdown DOM Rebuilds
- **Files**: `apps/web/public/js/components/layersPanel.js:234-376`, `apps/web/public/js/components/inspector.js:364-619`, `apps/web/public/js/components/dropdown.js:717`, `apps/web/public/js/components/graphicsInspector.js`, `apps/web/public/js/components/componentInspector.js`.
- **Finding**:
  - `layersPanel.js`: `renderTree()` creates ~10 DOM nodes per layer (`replaceChildren()`) with zero virtualization (`1,590` layers ≈ `15,900` DOM nodes inside the sidebar, already pre-rendered in SSR HTML!). `syncTree()` queries every `.layer-row` (`querySelectorAll`) and loops calling `getNode` + `isAncestorHidden` + `isAncestorLocked` (walking parent pointers with `structuredClone` per step) + 4 `querySelector` calls (**`O(N × depth)`** per selection change).
  - `inspector.js` + `dropdown.js`: Inspector sync runs `13+` `getSharedPropertyState()` scans on selection updates and calls `syncCustomSelect()`, which tears down and recreates all custom `<div role="option">` nodes (`listbox.replaceChildren()`) and pairs every `<select>` with a `MutationObserver`.

---

## 9. Prototype Performance Findings

### P1. Preview `pointermove` Executes 4× Full-Page `getNodeTree()` + `hitTestPage()` Calls
- **Files**: `apps/web/public/js/editor/prototypePreview.js:584-590`, `apps/web/public/js/pages/prototypePlayer.js:634-639`.
- **Finding**: On every mouse movement (`pointermove`) inside Prototype Preview, `onCanvasPointerMove()` calls `findInteractiveNodeForTrigger(point, ...)` **four separate times** (`ON_CLICK`, `ON_DRAG`, `WHILE_HOVERING` leave check, `WHILE_HOVERING` enter check). Each call invokes `engine.getNodeTree(activeFrame.pageId)` (deep-cloning the entire page) and `hitTestPage()`.
- **Measured Impact**: **`1.240 ms`** (Small) → **`12.575 ms`** (Medium) → **`78.474 ms` median / `101.830 ms` p95** (Large) of synchronous JS per `pointermove` event — blocking main-thread input at ~12 Hz on Large docs. *(Note: `prototypePlayer.js` was improved in Stage 15 to run 1 `hitTestPage` per move, though it still triggers 1 full-page `getNodeTree()` clone + 4× ancestor `getNode` walks per move.)*

### P2. Prototype Connection Map Overlay Rebuilds Full SVG & Badges DOM on Every Camera/Drag Tick
- **Files**: `apps/web/public/js/editor/prototypeOverlay.js:565-572, 650-661, 688-691`, `packages/editor-core/src/prototype/prototypeOperations.js:589-652`.
- **Finding**:
  - `prototypeOverlay.js` subscribes `render` directly to `camera.onChange`, `selectionEngine.onChange`, and noodle `pointermove` drags.
  - Every `render()` calls `collectPagePrototypeConnections()` (which calls `flattenNodeTree()` -> `getNodeTree()` + individual `engine.getNode(destId)` lookups) and `listPageFrames()`, totaling **`22.471 ms` median (`30.498 ms` p95)** on Large docs just in JS before SVG DOM work.
  - Every `render()` calls **`svgEl.replaceChildren(svgFrag)`** and **`badgesEl.replaceChildren(badgeFrag)`**, destroying and recreating every `<g>`, `<path>`, `<circle>`, flow badge button, and `click` listener at up to 60 FPS during pan/zoom or noodle dragging.
  - On `pointermove` hover (`:650-661`), it runs `getBoundingClientRect()` + `findVisibleTopLevelFrameAtDocPoint` (`listPageFrames`); on pages with `>24` frames, moving between frames forces a full SVG rebuild.

### P3. Unthrottled Synchronous Wheel Scrolling + Unconditional Canvas Backing-Store Reset
- **Files**: `apps/web/public/js/editor/prototypePreview.js:198-199, 667-691`, `apps/web/public/js/pages/prototypePlayer.js:291-292, 673-695`, `packages/editor-core/src/prototype/prototypeOperations.js:840-905` (`computeFrameScrollBounds`).
- **Finding**:
  - Both Preview and Player handle `wheel` events synchronously by running `computeFrameScrollBounds(engine, frame)` (recursively cloning descendants via `engine.getNode(childId)`) and calling `renderCurrent()` immediately per wheel tick without `requestAnimationFrame` coalescing.
  - `renderFrameToCanvas()` unconditionally assigns `canvasEl.width = ...; canvasEl.height = ...` on every render frame even when dimensions have not changed — forcing browsers to reallocate/clear the Canvas 2D backing store buffer on every scroll step and frame transition.

### P4. Prototype Inspector Panel Rebuilds & Custom Select Thrashing
- **Files**: `apps/web/public/js/components/prototypePanel.js:515-830`, `packages/editor-core/src/prototype/prototypeOperations.js`.
- **Finding**: Switching selection triggers `listDocumentFrames()`, `listPageScrollTargets()` (`flattenNodeTree`), full card `replaceChildren()`, and fresh `initCustomSelects()` / `syncCustomSelect()` passes on every structural update. Scroll bounds (`computeFrameScrollBounds`) measured fast (`0.175 ms` for 8 overflow children) but scale `O(descendants)` linearly per un-cached wheel event if a scrollable frame contains hundreds of children.

### P5. History Snapshots Recursive Key Sorting
- **Files**: `packages/editor-core/src/history/historySnapshots.js:24-43, 149-158`, `packages/editor-core/src/history/historyManager.js`.
- **Finding**: Recording node/document history commands calls `stableSerialize()` (recursively allocating and sorting `Object.keys()` arrays) on before/after snapshots to detect changes. Node move/undo/redo was fast for 1 node (`0.174 ms` median), though batch edits across 500+ nodes or large metadata trees scale with deep key traversal.

---

## 10. Application-Wide Findings

### A1. Large-Document SSR HTML Bloat (~4.06 MB for `1,590` Nodes) & Double Client Hydration
- **Files**: `apps/web/routes/webRoutes.js:1360-1372`, `apps/server/src/controllers/shareController.js:221-233`, `apps/web/views/pages/index.ejs:72-73`, `apps/web/views/partials/left-sidebar.ejs`.
- **Finding**: Editor routes flatten the entire active page (`engine.flattenNodeTree`) in Express to SSR-render every single layer row into HTML (`initialLayers`), **plus** embed the full JSON document in `#hf-frame-initial-document`.
- **Measured Impact**: For the `100`-frame / `1,590`-node document (`1.03 MB` JSON), `GET /files/frame/:uuid` outputs **`4,061,312` bytes (~3.87 MiB)** of uncompressed HTML (`224.932 ms` median SSR latency), **nearly 4× the document's JSON size**, even though `layersPanel.js` manages layers dynamically in the client!

### A2. Uncompressed HTTP Responses, 111 Unbundled JS Modules, & Global CSS Over-Fetching
- **Files**: `apps/server/src/app.js:41-43`, `apps/web/views/layouts/head.ejs:31-64`.
- **Finding**:
  - `app.js` serves static JS/CSS and EJS HTML with **zero `compression()` middleware** (`gzip`/`brotli` absent: `content-encoding: null`) and `Cache-Control: public, max-age=0` on static ES modules (requiring ETag revalidation across `111` editor modules on reload).
  - `head.ejs` loads **`18` separate `<link rel="stylesheet">` tags (`205,093` bytes)** on every non-landing route — meaning `/login`, `/setup`, `/files`, `/admin/*`, and `/share/proto/:uuid` all fetch **`97,703`-byte `editor.css`** and 12 editor component stylesheets that are unused outside the editor, plus external Google Fonts blocking links.

### A3. Double/Triple Engine Construction & JSON Round-Trips on Load, Save, and Autosave
- **Files**: `apps/server/src/services/projectService.js:2297, 2400-2580`, `apps/server/src/controllers/{projectController.js:125, shareController.js:90}`, `apps/web/public/js/core/{autosave.js:118, thumbnailGenerator.js:175}`.
- **Finding**:
  - **Read path (`GET /api/projects/:slug`)**: `buildEditorPayloadForProject` parses every page's `nodes_json`, loads it into `createDocumentEngine()`, serializes to JSON string (`serializeDocument`), then `projectController.js` calls `JSON.parse()` so `res.json()` can `JSON.stringify()` it again (`102.760 ms` median on Large).
  - **Save path (`PUT /api/projects/:slug/document`)**: `saveProjectDocument` runs `validateSerializedDocument()`, creates a second `createDocumentEngine()` (`tempEngine.deserializeDocument()`), deletes all `pages` rows (`DELETE FROM pages WHERE document_id = ?`), and re-inserts all pages synchronously (`195.190 ms` median on Large). `app.js:32` enforces `express.json({ limit: '4mb' })`, leaving ~4× headroom from a 1.0 MB doc before large vector paths hit `413 Payload Too Large`.
  - **Client autosave & thumbnail (`autosave.js:118`, `thumbnailGenerator.js:175`)**: Both invoke `JSON.parse(state.engine.serializeDocument())` synchronously (`24.914 ms` serialize + parse on Large), and 2.4s later `thumbnailGenerator` constructs a full second `DocumentEngine` + `deserializeDocument` (`84.176 ms`) + offscreen `renderSnapshotThumbnail` on the main UI thread.

### A4. Server Middleware Query Repetition & Uncached `listUserProjects` Subqueries
- **Files**: `apps/server/src/middleware/auth.js:146`, `apps/server/src/services/authService.js:305-334`, `apps/server/src/services/projectService.js:1713-1767`, `apps/web/routes/webRoutes.js:174, 267, 277`, `apps/server/src/database/client.js`.
- **Finding**:
  - `attachAuthContext` runs `hasAnyAdmin()` (`SELECT id FROM users WHERE role = 'admin' LIMIT 1`, `0.039 ms` indexed) + two sequential session/user queries on **every** non-static HTTP request, with zero in-memory caching for `hasAnyAdmin` (invalidated on admin bootstrap/delete).
  - `listUserProjects()` executes two correlated scalar subqueries per project row, parses `metadata_json` **twice per row**, and loads all active user documents into JS before filtering/sorting/slicing. On `GET /files`, `webRoutes.js` invokes both `computeUserProductCounts()` (fetching all rows) and `listUserProjects()`, causing `/files` with 50 projects to take `22.156 ms` (`232 KB` HTML).
  - **SQLite Indexes Check**: Existing migrations (`0000`–`0003`) are well-indexed (`users_role_idx`, `documents_user_trashed_opened_idx`, `documents_user_trashed_folder_idx`, `pages_document_sort_idx`, `user_sessions_token_hash_unique`, `assets_document_id_idx`), verified via `EXPLAIN QUERY PLAN`.

### A5. Memory & Event Listener Lifecycle Audit
- **Files inspected**: `workspaceLayout.js:508-535`, `viewport.js`, `prototypeOverlay.js`, `prototypePreview.js`, `prototypePanel.js`, `dropdown.js`.
- **Finding**: Most modern controllers (`workspaceLayout`, `canvasEngine`, `prototypeOverlay`, `prototypePanel`, `prototypePreview`) implement explicit `destroy()` / `removeEventListener()` hooks. However:
  - Continuous DOM replacement (`replaceChildren`) inside `prototypeOverlay.js` (per-badge `click` closures attached on every frame), `layersPanel.js`, and `dropdown.js` (`MutationObserver` per `<select>` + recreated option elements) elevates GC pressure on frequent selection/camera updates.
  - `viewport.js` / `dropdownBootstrap.js` rely on long-lived page lifetime; `prototypePanel.js` `openFlowDescriptionIds` cleans deleted/replaced IDs as of Stage 15.9, avoiding unbounded `Set` growth.
  - `server.js` in-memory `rateLimit.js` store uses interval cleanup without Redis; low risk at current scale.

---

## 11. Bottleneck Classification

### Critical Severity

| ID | Subsystem | Source Files & Functions | Reproduction Scenario | Measured Baseline | Root Cause | Optimization Strategy | Regression Risks |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`PERF-C1`** | **Document & Canvas Engine** | `packages/document-engine/src/engine.js` (`getNodeTree`, `flattenNodeTree`), `constants.js` (`cloneValue`), `packages/canvas-engine/src/renderer.js:82-84`, `hitTest.js:214` | Panning/zooming/dragging or hit-testing on Medium/Large page (`275–1,590` nodes) | `getNodeTree`: `2.941 ms` (Med) → **`18.270 ms` (Large)**; accounts for **55%** of `renderFrame` CPU (`32.960 ms`) | Every frame & hit-test calls `structuredClone` recursively on all nodes in active page + allocates new `ancestors` arrays | Add internal read-only snapshot/tree accessors for trusted pure engines (`getReadonlyPageTree` or structural revision memoization) & freeze/read-only views instead of cloning 60×/sec | Direct store mutation bugs if a consumer mutates a read-only node reference; preserve external public `cloneValue` contract for tests |
| **`PERF-C2`** | **Prototype Preview Hover** | `apps/web/public/js/editor/prototypePreview.js:584-590` (`onCanvasPointerMove`, `findInteractiveNodeForTrigger`) | Moving pointer over Preview canvas on Large doc (`100` frames / `1,590` nodes) | Simulated 4× lookup: `12.575 ms` (Med) → **`78.474 ms` median / `101.830 ms` p95** (Large) per `pointermove` | Calls `findInteractiveNodeForTrigger()` **4× per `pointermove`**, each triggering `getNodeTree()` clone + `hitTestPage()` | Perform **1×** `hitTestPage` per coalesced `rAF` frame using cached branch tree (`activeBranchCache`), then inspect node + ancestor chain once for all 4 trigger types (matching `prototypePlayer.js` pattern) | Missing hover leave/enter edge cases or `on_drag` suppression if ancestor order changes |
| **`PERF-C3`** | **Canvas Engine / Components** | `packages/document-engine/src/components.js:175-188, 417` (`findMainComponentByIdInStore`, `resolveInstanceTreeInStore`), `packages/canvas-engine/src/pageRenderer.js:91` (`expandTreeInstances`) | Active page with `60+` component instances (`1,590` total nodes) | Included in `32.960 ms` Large `renderFrame` CPU baseline | O(N) linear scan of `store.nodesById.values()` per `INSTANCE` on every frame + zero caching of resolved instance trees | Maintain `Map<docId, Map<componentId, nodeId>>` index in `store` (`O(1)` lookup) and cache resolved instance subtrees keyed by `(mainCompVersion, instanceVersion)` | Stale instance rendering after Main Component edits, Undo/Redo, page duplicate, or delete if index/cache invalidation misses a mutation hook |

### High Severity

| ID | Subsystem | Source Files & Functions | Reproduction Scenario | Measured Baseline | Root Cause | Optimization Strategy | Regression Risks |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`PERF-H1`** | **Canvas Viewport Rendering** | `packages/canvas-engine/src/pageRenderer.js`, `nodeRenderer.js`, `gridRenderer.js:60-74`, `shapeRenderer.js:543-587` | Continuous pan/zoom on Large page (`100` frames, `1,590` nodes) | `15,479` 2D calls/frame; Small grid = `2,620` calls; 60 pan frames = **`1,805.997 ms`** CPU | Zero viewport frustum culling (draws offscreen frames & labels); grid draws individual dot `fillRect` loops; text measurer recreated per node/frame | Implement AABB viewport frustum culling (`getVisibleDocumentBounds`), spatial grid index for `>100` root nodes, `CanvasPattern` / single-path grid rendering, and shared text measurer per `ctx` | Clipped strokes/shadows/rotations popping at screen edges if bounds omit stroke/shadow/rotation padding; wrong text metrics on font load |
| **`PERF-H2`** | **Editor SSR Payload & Hydration** | `apps/web/routes/webRoutes.js:1360-1372`, `apps/web/views/pages/index.ejs`, `apps/web/views/partials/left-sidebar.ejs` | Opening Large document (`100` frames, `1,590` nodes) via `GET /files/frame/:uuid` | **`4,061,312` bytes** (`3.87 MiB`) HTML; **`224.932 ms`** median server render | Embeds both `1.03 MB` JSON snapshot AND ~`2.9 MB` pre-rendered `initialLayers` SSR HTML (`<li>` + `<svg>`) | Omit SSR `initialLayers` DOM for large pages (or SSR top-level visible rows only) and let virtualized `layersPanel.js` render viewport rows directly from `#hf-frame-initial-document` | Brief FOUC/empty Layers pane before `app.js` initializes (`DOMContentLoaded`), or stage tests asserting raw SSR `<li>` markup |
| **`PERF-H3`** | **Static Asset & HTTP Delivery** | `apps/server/src/app.js:41-43`, `apps/web/views/layouts/head.ejs:31-64` | Cold & warm page loads on `/files/frame/:uuid`, `/files`, `/share/proto/:uuid` | **`111` JS modules (`1,326 KB`)**, **`18` CSS `<link>`s (`205 KB`)**, `0` gzip/brotli, `max-age=0` | No HTTP `compression`/pre-compressed serving, immutable/revalidation headers un-tuned, and `head.ejs` loads `editor.css` (`97.7 KB`) on `/files`, `/login`, `/admin`, and Player | Enable Express `compression` (gzip/brotli, respecting BREACH/CSRF separation on secrets vs static assets), scope `editor.css`/component CSS strictly to editor pages, self-host/defer fonts | CSS selector regressions on `/files` or `/share/proto` if any shared rule accidentally lived in `editor.css`; CSP changes if non-`'self'` assets altered |
| **`PERF-H4`** | **Prototype Connection Map SVG Churn** | `apps/web/public/js/editor/prototypeOverlay.js:565-572, 650-691`, `prototypeOperations.js:589-652` | Panning/zooming or dragging a connection noodle in Prototype Mode on a Large doc | `collectPagePrototypeConnections`: **`22.471 ms` median** (Large JS only); full `svgEl.replaceChildren()` + `badgesEl.replaceChildren()` per frame | `camera.onChange` & `pointermove` re-query `flattenNodeTree()`, rebuild every SVG node & badge button + listener every tick | Cache parsed connections keyed by doc structure/proto revision; pan/zoom via SVG `viewBox` or group transform (`transform`) without rebuilding `<path>`s; update only `.is-draft` during drag | Visual desync between canvas camera and connection handles during resize/zoom if `viewBox`/transform math drifts; Stage 15.8 hover/offset bugs |
| **`PERF-H5`** | **Drag Loop & Overlay DOM Rebuild** | `apps/web/public/js/editor/viewport.js:65-100, 350-393, 897-911`, `selectionOverlay.js:85-191`, `moveOperation.js:54-63` | Rapid pointer pan/zoom or 120Hz mouse drag-move | Move 50 ticks: `14.7–20.9 ms` engine + synchronous DOM ruler/overlay rebuilds on every tick | No `rAF` coalescing on `pointermove`; `applyReconcileSelection` uses `JSON.stringify` bounds comparison; `renderRulerTicks()` + `selectionOverlay` rebuild DOM every tick | Coalesce `pointermove` to 1 update per `rAF`; replace `JSON.stringify` bounds diff with numeric epsilon diff; reuse ruler tick pools and only re-render rulers on camera step changes | Cursor/handle lag by up to 1 frame (`<=16ms`) or missed final pointer coordinate if `pointerup` fails to flush last pending move |
| **`PERF-H6`** | **Backend Load/Save Serialization & DB Rewrite** | `apps/server/src/services/projectService.js:2297, 2400-2580`, `projectController.js:125`, `autosave.js:118`, `thumbnailGenerator.js:175` | Opening or autosaving a `1,590`-node document (`1.03 MB` JSON) | `GET /api`: **`102.760 ms`**; `PUT /api`: **`195.190 ms`** (`p95: 201.384 ms`); client `serialize`: `24.914 ms` | Double `DocumentEngine` instantiation, `serialize -> parse -> res.json(stringify)`, full `DELETE FROM pages` + re-insert of unmodified pages, client background double-engine thumbnail | Stream/avoid `serialize -> JSON.parse -> JSON.stringify` double pass; track dirty pages in autosave/DB update (`UPDATE` modified page only instead of `DELETE + INSERT all`); offload/defer thumbnail engine reuse | Broken revision/conflict/FK guarantees, skipped `validateSerializedDocument` guards, or stale pages if dirty-page tracking diverges from `deletePage` |

### Medium Severity

| ID | Subsystem | Source Files & Functions | Reproduction Scenario | Measured Baseline | Root Cause | Optimization Strategy | Regression Risks |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`PERF-M1`** | **Preview & Player Wheel Scroll & Canvas Reset** | `apps/web/public/js/editor/prototypePreview.js:198-199, 667-691`, `apps/web/public/js/pages/prototypePlayer.js:291-292, 673-695`, `prototypeOperations.js:840-905` | Rapid trackpad wheel scrolling (`60–120 Hz`) on scrollable Frame in Preview/Player | `computeFrameScrollBounds`: `0.175 ms` (8 children), synchronous re-render + buffer reset per event | Un-coalesced `wheel` runs recursive `engine.getNode()` bounds walk + immediate `renderCurrent()`, which unconditionally sets `canvasEl.width = w` (resetting 2D buffer!) | Coalesce wheel redraws via `rAF`, cache scroll bounds per active frame until doc change, and assign `canvasEl.width/height` only when dimensions actually differ | Stale scroll bounds if children resized live (less issue in read-only Player), or missed frame clear when canvas dims stay equal (`clearRect` required) |
| **`PERF-M2`** | **Layers Panel Non-Virtualized DOM & `O(N × depth)` Sync** | `apps/web/public/js/components/layersPanel.js:234-376` (`renderTree`, `syncTree`) | Expanding/selecting nodes inside `1,590`-node document | Unmeasured DOM paint; creates ~15,900 DOM elements & runs `1,590 × 4` `querySelector`s on sync | No viewport windowing (`virtual scroll`); `syncTree` scans every row and recomputes ancestor lock/hide chains via `structuredClone` | Implement fixed-height row virtualization (`28px` row height) and a precomputed `Map<nodeId, rowElement>` + active-pass visibility/lock inheritance cache | Drag-and-drop autoscroll, inline rename focus loss, keyboard `ArrowUp/Down`, and `revealLayer()` scrolling must work with virtualized rows |
| **`PERF-M3`** | **Workspace Project Listing Double Queries** | `apps/web/routes/webRoutes.js:174, 267, 277`, `apps/server/src/services/projectService.js:1713-1767` (`listUserProjects`) | Visiting `/files` with `50–500` projects | `GET /files` (50 docs): **`22.156 ms`**, `232,095` bytes HTML | `webRoutes` queries all non-trashed projects twice (`computeUserProductCounts` + `listUserProjects`), parses `metadata_json` 2× per row, correlates subqueries, sorts/paginates in JS | Consolidate counts into SQL `GROUP BY` or reuse the single query result; parse `metadata_json` once; push `LIMIT/OFFSET`/sorting to SQL where applicable | Subtle locale/numeric sort order mismatch (`Intl.Collator` `name-asc`) or leaking trashed/other-user counts across filters |
| **`PERF-M4`** | **Inspector & Custom Dropdown Churn** | `apps/web/public/js/components/inspector.js:364-619`, `dropdown.js:717` (`syncCustomSelect`), `graphicsInspector.js`, `componentInspector.js` | Clicking across frames/text/components rapidly | Code-level (`O(options)` DOM rebuilds + `13+` shared property scans per selection) | `syncCustomSelect` calls `listbox.replaceChildren()` on every sync; Inspector loops nodes 13+ times independently; `MutationObserver` attached per select | Compute shared properties in a single node pass; skip `syncCustomSelect` DOM rebuild if option values/labels signature unchanged | Stale `<option>` disabled/selected sync or broken `Mixed` UI display across Stage 08/10.7/15.2 dropdowns |
| **`PERF-M5`** | **Prototype Connection Render `O(I)` DB/Engine Lookups** | `packages/editor-core/src/prototype/prototypeOperations.js:589-652` | Collecting `200` prototype interactions across `100` frames | Contributes to `22.471 ms` (`collectPagePrototypeConnections`) | Calls `flattenNodeTree()` + per-interaction `engine.getNode(destId)` (cloning destination nodes redundantly) + `listPageFrames()` | Build one `Map<id, node>` from the single active-page tree traversal (only calling `getNode` for cross-page targets) | Cross-page target resolution misses if map omits non-active-page destination frames |

### Low Severity

| ID | Subsystem | Source Files & Functions | Reproduction Scenario | Measured Baseline | Root Cause | Optimization Strategy | Regression Risks |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`PERF-L1`** | **Auth Middleware Per-Request Query** | `apps/server/src/middleware/auth.js:146`, `authService.js:305-334` | Every API/web request (`/api/health`, `/files`, autosave) | `0.039 ms` (`users_role_idx`) + 2 session/user queries | `hasAnyAdmin()` re-queried on every request; `user_sessions` and `users` queried separately instead of `JOIN` | Cache `hasAnyAdmin` boolean in memory (invalidate cleanly on `/setup` and user deletion); combine session+user lookup into 1 SQL `JOIN` | Returning stale `hasAnyAdmin = false` after admin creation or `true` if DB reset externally without cache invalidation |
| **`PERF-L2`** | **Node Canvas `TextMeasurer` & SVG Sprite Reuse** | `shapeRenderer.js:543-587`, `apps/web/views/partials/svg-sprite.ejs` | Rendering text nodes; SSR loading pages | `8,775` bytes inline SVG duplicated per HTML response | Recreates `createCanvasTextMeasurer` wrapper per text node per frame; SVG sprite inlined in every HTML page instead of cached external SVG + `<use>` (CORS-same-origin) | Reuse measurer per `ctx` WeakMap; optionally keep sprite inline (only `8.6 KB` and saves 1 HTTP RTT) or compress HTTP responses | External SVG `<use href>` fails in older environments or breaks strict CSP/tests asserting inline `#ico-*` presence — keeping sprite inline with gzip is safer |
| **`PERF-L3`** | **History Snapshot Key-Sorting** | `packages/editor-core/src/history/historySnapshots.js:24-43` (`stableSerialize`) | Undoing/redoing batch transforms on `100+` selected nodes | `0.174 ms` for 1-node cycle; scales linearly with key count | `stableSerialize()` recursively builds sorted key arrays + stringifies nested objects to detect no-ops | Fast shallow/reference equality short-circuit before deep structural equality check | Silent no-op commands recorded on Undo stack or false negative skipping valid nested metadata edits |

---

## 12. Optimization Recommendations (Prioritized Action Plan)

| Priority | Action Item | Target Bottlenecks | Expected Impact *(Analytical Estimate)* | Complexity / Risk |
| :--- | :--- | :--- | :--- | :--- |
| **P0 (Immediate)** | **Fix Prototype Preview 4× Redundant `hitTestPage` + `getNodeTree()` Cloning** (`prototypePreview.js` -> single coalesced `hitTest` + single ancestor walk) | `PERF-C2` | Reduces Large-doc Preview hover CPU by **~75% (`78.5 ms` → `<18 ms`, and `<2 ms` combined with `PERF-C1`)** | **Low** — matches existing `prototypePlayer.js` architecture |
| **P0 (Immediate)** | **Read-Only Non-Cloning Tree/Node Accessor & Component Index inside Engine Hot Paths** (`renderer.js`, `hitTest.js`, `components.js`, `prototypeOperations.js`) | `PERF-C1`, `PERF-C3`, `PERF-M5` | Eliminates `structuredClone` overhead (`18.3 ms`/frame on Large) and `O(N)` component scans; **~55–65% CPU reduction** across render, hit-test, marquee, and prototype map | **Medium** — requires strict read-only discipline / `Object.freeze` in dev/test |
| **P1 (High Impact)** | **Viewport Frustum Culling + `CanvasPattern` Grid Caching + Conditional Canvas Backing Reset** (`pageRenderer.js`, `gridRenderer.js`, `prototypePreview.js`, `prototypePlayer.js`) | `PERF-H1`, `PERF-M1` | Cuts `15,479` Large 2D calls & `2,400` grid calls dramatically when zoomed in; eliminates backing-store flashes & redundant allocations | **Low–Medium** — preserve stroke/shadow/rotation bleed padding (`+margin`) |
| **P1 (High Impact)** | **Coalesce `pointermove`/`wheel` to `rAF`, Optimize Bounds Diff, & Incremental Overlays** (`viewport.js`, `selectionOverlay.js`, `prototypeOverlay.js`, `moveOperation.js`) | `PERF-H4`, `PERF-H5`, `PERF-M1` | Caps drag/pan/scroll updates at display refresh rate, stops SVG/ruler DOM churn per pixel (`replaceChildren`), removes `JSON.stringify` in drag loop | **Medium** — requires preserving Stage 15.8 hover/noodle/`viewBox` fidelity & `pointerup` flush |
| **P1 (High Impact)** | **HTTP Compression (`gzip`/streaming), Scoped Non-Editor CSS, Static Asset Cache Tuning & Trim Large SSR Layer HTML** (`app.js`, `head.ejs`, `webRoutes.js`) | `PERF-H2`, `PERF-H3` | Cuts Large Editor HTML (`4.06 MB`) & `1.33 MB` JS + `205 KB` CSS transfer size by **~70–85%**, eliminates `editor.css` download on `/files`, `/login`, `/share/proto` | **Medium** — verify CSP, BREACH safety (never compress secrets in mixed bodies if sensitive), & Stage CSS tests |
| **P2 (Medium Impact)** | **Eliminate Backend JSON Double-Parse/Stringify & Dirty-Page Incremental SQLite Writes** (`projectService.js`, `projectController.js`, `shareController.js`, `autosave.js`) | `PERF-H6` | Cuts Large save/load latency (`195 ms` / `103 ms`) substantially and avoids deleting/re-inserting unchanged pages | **Medium–High** — must maintain atomic `revision` conflict (`409`), validation, & rollback |
| **P2 (Medium Impact)** | **Layers Tree Virtualization & Consolidate `/files` Queries + Inspector Single-Pass Sync** (`layersPanel.js`, `inspector.js`, `dropdown.js`, `webRoutes.js`, `projectService.js`) | `PERF-M2`, `PERF-M3`, `PERF-M4` | Keeps DOM node count `<200` regardless of layer count, cuts `/files` DB overhead in half | **Medium–High** — DnD autoscroll, `revealLayer()`, & Stage 14.2/14.7 tests |
| **P3 (Low Risk Polish)** | **Auth `hasAnyAdmin` Cache + Session Join, TextMeasurer WeakMap, History Equality Fast-Path** (`auth.js`, `authService.js`, `shapeRenderer.js`, `historySnapshots.js`) | `PERF-L1`, `PERF-L2`, `PERF-L3` | Minor per-request latency & batch-Undo polish | **Low** |

---

## 13. Regression and Security Considerations

Every Stage 16.2+ optimization **must preserve** these platform guarantees without exception:

1. **Authentication & Session Integrity (`auth.js`, `authService.js`)**: Any `hasAnyAdmin` caching must invalidate transactionally on admin creation (`/setup`), CLI bootstrap parity, and user deletion; session validation must always reject expired/disabled/revoked sessions and honor `mustChangePassword`.
2. **Ownership & Share Access Isolation (`projectService.js`, `shareService.js`, `assetService.js`)**: Caching or read-only fast paths must remain strictly scoped by `user_id` (`owner`) or verified server-authoritative `metadata_json._share` rules. Client autosave must never write `_share`, `product`, or `_thumbnail`.
3. **CSRF, Origin & Strict CSP (`app.js`, `head.ejs`)**: Enabling HTTP compression or tuning static `Cache-Control` / CSS splitting must preserve `script-src 'self'; style-src 'self'; object-src 'none'`, zero inline `style=`/`on*=`, and `Cache-Control: no-store` on HTML, API JSON, and auth/share endpoints. Keep `Cache-Control: public` static caching strictly away from user-private endpoints or dynamic JSON.
4. **Safe DOM Manipulation (`layersPanel.js`, `prototypeOverlay.js`, `sidebarSearch.js`)**: Incremental DOM patching / virtualization must continue using `createElement`, `createElementNS`, and `textContent` — never `innerHTML` with user-supplied layer names, flow names, or search queries.
5. **Database & Undo/Redo Invariants (`projectService.js`, `history/`)**: Incremental page writes must keep atomic SQLite transactions, optimistic `expectedRevision` `409 REVISION_CONFLICT`, `CORRUPT_PAGE_DATA` checks, and `409 PAGE_ID_CONFLICT` uniqueness. Read-only Engine optimizations must **never** allow Selection, Layers, or Canvas code to mutate `store` objects directly (breaking Undo/Redo snapshots or `validateStoreDocument()`).
6. **Layer Order & Prototype Parity (`DEC-010`, Stage 15.8, Stage 15.9)**: Spatial indexing or viewport culling must render Siblings `length - 1 -> 0` and hit-test `0 -> length - 1` identically to unculled traversal; Prototype Connection Map transforms must preserve handle offsets (`+16px`), `viewBox` pixel alignment, hidden toggling (`setHidden`), and Preview/Player scroll bounds & hit-test offsets.

---

## 14. Verification Results *(Stage 16.1 Baseline — Unmodified Codebase)*

| Verification Check | Command / Tool | Outcome | Evidence |
| :--- | :--- | :--- | :--- |
| **Full Automated Test Suite** | `npm test` (`node --test tests/*.test.js`) | **`PASS`** | **`252/252` passed** (`0` fail, `0` cancelled, `0` skipped, `34,471.60 ms`) |
| **JavaScript Syntax Check** | `npm run lint` (`node scripts/check-syntax.js`) | **`PASS`** | **`203` JavaScript modules** verified cleanly |
| **Applet Build Check** | `compile_applet` | **`PASS`** | Verified zero build issues (no runtime files modified) |
| **SQLite Integrity & Schema** | `npm run db:check` + `npx drizzle-kit check` | **`PASS`** | `healthy: true`, `SQLite 3.54.1`, `WAL`, `foreignKeysEnabled: true`, `integrityOk: true`, `4` migrations, `7` tables, `0` FK violations, `0` invalid JSON; `Everything's fine` |
| **Reproducible Engine & Server Benchmarks** | Isolated `/tmp/` Node benchmark scripts *(removed after run)* | **`PASS`** | Captured Small / Medium / Large timings across Doc, Canvas, Selection, Prototype, History, SSR, API, & SQLite |
| **Browser Paint / TTI / GPU FPS** | Headless Browser (Chromium / Playwright) | **`UNAVAILABLE`** | Neither Chromium nor Playwright installed in container environment |
| **Source Modification Check** | File inspection & `npm run db:check` | **`PASS`** | Zero runtime, schema, migration, or dependency files altered; `./storage/hf-studio.db` untouched |

---

## 15. Next Milestones and Remaining Limitations

### Recommended Next Milestone
- **`Stage 16.2 — Performance Optimization Implementation`**: Implement `P0` and `P1` optimizations identified in Section 12, gated against a repeatable benchmark comparison suite proving measurable latency/allocation reductions while maintaining **`252/252+` `npm test` pass** and strict CSP/security parity.

### Remaining Limitations of Stage 16.1
1. **No Live Browser Telemetry**: Paint, style recalculation, compositor GPU time, ES module parallel network waterfall, and client JS heap profiles remain **`Unavailable`** until benchmarked in Chromium / DevTools outside this container.
2. **Synthetic Benchmark Workloads**: Synthetic `2` / `25` / `100`-frame documents test structured geometry, text, components/instances, and prototype links reproducibly, though real-world documents heavy in complex Bézier vectors (`NODE_TYPES.VECTOR`) or large base64/binary `IMAGE` fills will amplify Canvas path tessellation and asset decode cost further.
3. **Manual Approval Separation**: Stage 15, Stage 15.8, and Stage 15.9 remain `Implementation Complete — Manual Visual Verification Pending` and were **not** altered by this audit.
