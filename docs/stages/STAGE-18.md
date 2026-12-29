# STAGE 18 — Developer Mode & Design Handoff

**Project:** HF Studio  
**Product:** HF Frame  
**Stage:** 18 — Developer Mode & Design Handoff  
**Version:** `0.15.0` *(verified against `/package.json`; zero new npm dependencies, zero DB migrations)*  
**Task Type:** Read-Only Design Inspection, Geometry Measurements, Deterministic Code Generation, Design Tokens, Server ZIP Handoff Export  
**Date:** 2026-12-29  
**Implementation Environment:** Google AI Studio — Helium (`Node.js v22.24.0`, `SQLite 3.54.1`)  
**Status:** **`Implementation Complete — Manual Visual Verification Pending`**  
*(Stage 18 MUST NOT be marked `Approved` until owner visual verification confirms Developer Mode across real browsers; refined by [Stage 18.5](./STAGE-18.5.md) prior to a separate **Beta Release Readiness** assessment: **Closed Beta → Open Beta**.)*

---

## 1. Executive Summary

Stage 18 integrates **Developer Mode & Design Handoff** directly inside the canonical HF Frame editor (`/files/frame/:uuid`) while keeping `/apps/web/views/pages/products/frame.ejs` strictly preserved as the HF Frame `/files/frame/` workspace listing view.

- **Single Integrated Editor:** Switching between **Design** and **Dev** (`?m=dev` / `?m=design` or via the bottom-toolbar segmented toggle) preserves the active document, active page, selection, canvas camera/zoom, Undo/Redo stack, `state.isReadOnly`, unrelated query params, and `#fragment` — using browser History `pushState`/`popstate` without duplicate entries or accidental document dirtying/autosave.
- **Strict Read-Only Edit Protection:** In Developer Mode, node/page creation, dragging, resizing, rotating, deleting, renaming, visibility/lock toggling, reordering, image import, paste, and mutation hotkeys are blocked (`V` Move for selection + `H` Hand/pan + zoom/copy remain enabled).
- **Pure `@hf-fig/editor-core` Handoff Pipeline (`packages/editor-core/src/dev/`):** Zero hardcoded sample values and zero DOM/Canvas scraping; reads solely from Document Engine models with read-only component `INSTANCE` virtual resolution and override preservation.
- **Server-Side Bundle Packaging (`apps/server/src/controllers/handoffController.js`):** Serves both JSON preview (`format: 'preview'`) and CRC-32 uncompressed ZIP archives (`application/zip` containing `tokens.css`, `styles.css`, `index.html`, `index.ejs`, `manifest.json`, `REPORT.md`, and verified `assets/*` binaries) with authentication/CSRF/`Origin`, share visibility enforcement (`404`/`401`/`403`), `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and max `10,000`-node scope bounds.

---

## 2. Roadmap Governance

| Stage | Name | Status | Notes |
| :--- | :--- | :--- | :--- |
| **Stage 17** | Quality Assurance | `Approved` | Owner approval recorded prior to Stage 18 |
| **Stage 18** | Developer Mode & Design Handoff | `Implementation Complete — Manual Visual Verification Pending` | Automated verification passed (`311/311`); browser visual review pending |
| **Stage 18.5** | Developer Mode & Editor UI Refinement | `Implementation Complete — Manual Visual Verification Pending` | Direct UI refinement over Stage 18 (`315/315`); required before Beta approval/readiness review |
| **Beta Milestone** | Closed Beta → Open Beta | `Planned` | Separate **Beta Release Readiness** gate after Stage 17, 18 & 18.5 approvals; Closed Beta first, Open Beta after stability & feedback review |
| **Stage 19** | HTML to Design Importer | `Planned` | Ordered after Stage 18 & Stage 18.5 / Beta milestones |
| **Stage 20** | AI Design Agent System | `Planned` | Ordered after Stage 19 |

---

## 3. Architecture & Implemented Modules

### 3.1 Pure Handoff Core (`packages/editor-core/src/dev/`)
1. **`devInspectorModel.js`**: `resolveNodeForDev`, `extractNodeInspection`, `formatColorForCss`, `formatGradientForCss`, `formatShadowForCss`. Inspects X/Y/W/H/rotation, constraints, layout direction, gap (`layoutGap ?? itemSpacing`), padding/margin CSS shorthand, fills/gradients/image asset refs, border/radius, opacity, shadows, typography (`fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`, `textAlign`, `color`), node type/parent/component/instance metadata. Handles 0 selection (page inspection), 1 selection (omits unsupported properties cleanly), and multi-selection (`Mixed` aggregation).
2. **`devMeasurements.js`**: `computeDevMeasurements` computes selection bounds, parent container edge distances, nearest orthogonal sibling gaps, and alignment relationships (`left`, `center`, `right`, `top`, `middle`, `bottom`) from deterministic Document Engine geometry without per-frame allocations.
3. **`devTokens.js`**: `extractDesignTokens`, `formatTokensCss` deduplicates document colors, gradients, font families, sizes, weights, corner radii, spacing/gaps, and shadows into `--hf-*` `:root` CSS custom properties derived exclusively from real document data.
4. **`devCodeGenerators.js`**: `generateCssCode`, `generateHtmlCode`, `generateEjsCode`, `sanitizeHandoffUrl`, `escapeHtml`, `escapeHtmlAttr`, `escapeCssIdent`, `escapeCssString`. Produces deterministic CSS (semantic flex when `layoutMode` is set, explicit relative/absolute bounds otherwise, zero `hf-fig-` editor CSS leaks), escaped semantic HTML (`h1–h3`, `p`, `span`, `a`, `button`, `img`, `section`, `div` with unsafe URL scheme blocking), and safe read-only `.ejs` templates (zero unescaped `<%-`, zero DB/server/editor-global calls).
5. **`devHandoffPackage.js` & `zipBuilder.js`**: `buildHandoffBundle`, `packageHandoffBundleAsZip`, `buildZipArchive`, `parseZipArchive`, `normalizeZipEntryName` assemble the complete bundle with IEEE CRC-32 checksums, normalized bundle asset paths (`assets/<sanitized-name>.<ext>`), transparency/limitations report (`REPORT.md`), and clean `manifest.json` omitting filesystem paths and private user/session metadata.

### 3.2 Client Mode Controller, UI & Guard Rails (`apps/web/`)
- **URL & Mode Lifecycle (`apps/web/public/js/core/modeController.js`)**: Parses `?m=dev` / `?m=design`, switches bottom toolbar `Design | Dev` segmented pill, updates CSS `.is-dev-mode` workspace class, switches Inspector tabs (`inspector.ejs` ↔ `developer.ejs`), syncs `popstate`, preserves query params & hash, never marks document dirty (`autosave.js` skips change events during mode switches).
- **Canvas Measurements Overlay (`apps/web/public/js/editor/developerOverlay.js`)**: Non-interactive SVG redlines displaying parent inset measurements, nearest sibling gaps, and alignment guides for selected elements in Dev Mode.
- **Developer Panel (`apps/web/public/js/components/developerPanel.js`, `apps/web/views/partials/inspector/developer.ejs`, `apps/web/public/css/developer-mode.css`)**: Inspection rows with click-to-copy property values, measurements readout, `CSS` / `HTML` / `EJS` code inspector tabs, `Design Tokens` list & CSS `:root` view, Clipboard API + safe `execCommand` fallback (`clipboardCopy.js` — only reports success after actual completion), scope selector (`Selection` / `Current Page`), and ZIP Handoff export button.
- **Mutation Blocking Guards**: Updated `toolbar.js`, `bottomToolbar.js`, `keyboard.js`, `viewport.js`, `clipboard.js`, `contextMenu.js`, `imageImporter.js`, `layersPanel.js`, and `pagesPanel.js` so no design data can be edited while `state.activeBottomMode === 'dev'`.

### 3.3 Server Routes & Export API (`apps/web/routes/webRoutes.js`, `apps/server/`)
- Canonical `/files/frame/:uuid` uppercase redirect `sanitizePreservedSearch` retains `?m=dev` and `?m=design`.
- `renderProjectEditor` & `renderSharedEditor` populate `handoffEndpoint` inside `projectMetaJson`.
- `POST /api/projects/:slug/handoff` (`requireAuth`, `requirePasswordChanged`, `exportRateLimiter`, `apiExportProjectHandoff`) and `POST /api/share/frame/:documentId/handoff` (`exportRateLimiter`, `apiExportSharedHandoff`) enforce CSRF/`Origin`, project ownership/share rules, asset storage path safety (`resolveSafeStoragePath`), raster/SVG dimension extraction, and `MAX_HANDOFF_NODES = 10000`.

---

## 4. Verification Summary

- **`node --test tests/stage18-developer-mode.test.js`:** `7/7` PASS (`1,302.39 ms`) covering URL/history/mutation guards (`18.1`), inspection/instance resolution (`18.2`), measurements (`18.3`), code generation/escaping/source-protection (`18.4`), clipboard fallback & token deduplication (`18.5`), server ZIP/CRC-32/auth/CSRF/share matrix (`18.6`), and `100`/`500`/`1,600`-node performance benchmarks (`18.7`, completing in `< 200 ms`).
- **Full `npm test`:** **`311 / 311` PASS** across **`56`** test files (`0` fail, `0` cancelled, `0` skipped, `36,415.99 ms`).
- **Build & Syntax Lint:** `npm run lint` verified **`236` JavaScript modules** cleanly; `compile_applet` & `lint_applet` PASS; **`61/61` EJS views** pass strict CSP scan (`0` inline `style=`, `0` inline `on*=`, `0` unsafe raw `<%-`).
- **Database Integrity:** `npm run db:check` `healthy: true` (`SQLite 3.54.1`, `4` migrations, `7` tables, `0` invalid JSON); `npx drizzle-kit check` PASS; `npm run db:storage-audit` `healthy: true`.
- **Manual Browser Visual Verification:** **`PENDING`** (`NO_HEADLESS_BROWSER`).
