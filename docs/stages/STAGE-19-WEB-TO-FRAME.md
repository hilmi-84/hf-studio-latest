# STAGE 19 — Web to Frame

**Project:** HF Studio / HF Frame  
**Version:** `0.16.0` (single authoritative source: root `/package.json`)  
**Stage:** `19`  
**Status:** **`Implementation Complete — Manual Visual Verification Pending`**  
**Date:** `2026-12-29`  
**Dependencies:**  
- Document Engine, Canvas Engine, Text Engine, Graphics Engine, Component System, Asset Management, Persistence (`Stage 00–14.1`, `Approved`; `Stage 14.8`, `Approved` per project records — internal `STAGE-14.8.md` header still shows older pending wording)  
- Stage 17 — Quality Assurance (`Approved`)  
- Stage 18 — Developer Mode & Design Handoff (`Implementation Complete — Manual Visual Verification Pending`)  
- Stage 18.5 — Developer Mode & Editor UI Refinement (`Implementation Complete — Manual Visual Verification Pending`)  
- Stage 18.6 — Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration (`Implementation Partially Complete — Runtime Migration Pending` — active runtime `Node.js v22.24.0`, target `26.15.1`)  
- Stage 20 — AI Design Agent System (`Deferred — Future Development`; **zero dependency in Stage 19**)

> **Zero-AI Architecture Guarantee:** Stage 19 implements **100% deterministic engineering** (headless Chromium capture, CDP `DOM` + `getComputedStyle()` extraction, pure layout reconstruction, magic-byte & SVG sanitization, and Document Engine serialization). There are **zero** LLM calls, **zero** Vision Models, **zero** AI Agents, **zero** generative APIs, and **zero** external AI services.

> **Do Not Self-Approve:** Stage 19 transitions from `Planned` → `In Progress` → **`Implementation Complete — Manual Visual Verification Pending`**. Only the project owner may change status to `Approved` after live interactive preview verification.

> **Follow-Up Refinement (`Stage 19.1`):** Relative URL resolution against `finalPageUrl`, native `image/avif` support, custom WOFF2 font extraction/deduplication, native flat rich text runs, CSS Grid/Sticky/Fixed/Filter metadata, and deduplicated diagnostics were subsequently implemented in [**STAGE 19.1 — Web to Frame Reconstruction, Asset Extraction & Typography Refinement**](./STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md) (`Implementation Complete — Manual Visual Verification Pending`). Historical Stage 19 notes below are preserved unchanged.
>
> **Follow-Up Expansion (`Stage 19.2`):** Universal WOFF2/WOFF/TTF/OTF font upload & management (`409 ASSET_IN_USE`, handoff ZIP `@font-face`), 7 generic CSS fonts, CSP-safe mirrored rich-text live editor backdrop (plus Undo stale-runs fix), HSL/HSLA & complex/repeating/multi-layer linear gradients, isolated `IFRAME` placeholder frames, offscreen `backdrop-filter: blur()` fallback, and grouped diagnostics were implemented in [**STAGE 19.2 — Universal Font Import, Rich Text Color Editing & Web Reconstruction Fidelity**](./STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md) (`Implementation Complete — Manual Visual Verification Pending`).

---

## 1. Objective & End-to-End Flow

Stage 19 adds **Web to Frame**, enabling authenticated HF Frame users to enter a public `http://` or `https://` website URL and reconstruct the live page deterministically into **editable native HF Frame nodes** (`FRAME`, `TEXT`, `RECTANGLE`, `ELLIPSE`, `LINE`) rather than a single flattened screenshot:

1. User opens **HF Frame** (`/files/frame/:uuid`) and selects **Web** in the left navigation rail (`data-leftnav-tab="html-to-design"`) or **`HF Frame ▸ Web to Frame...`** in the topbar dropdown.
2. User enters a website URL, chooses Desktop (`1440×900`) and/or Mobile (`390×844`) viewports, and starts **Capture & Reconstruct**.
3. Server validates the URL against strict SSRF & DNS-pinning guards and captures the page via an isolated headless Chromium (`chrome-headless-shell`) CDP session.
4. Capture engine extracts the visible DOM hierarchy, bounding rects, `getComputedStyle()` typography/fills/borders/radii/shadows/overflow/flex/grid, text runs, inline `<svg>` payloads, and image references, plus a **reference screenshot** per viewport (for preview comparison only).
5. Asset extractor validates raster magic bytes (`PNG`, `JPEG`, `WebP`, `GIF`), sanitizes SVGs (`sanitizeSvgContent`), deduplicates via SHA-256, and stages buffers in memory only inside an owner-scoped preview session (no DB/disk writes on preview).
6. Deterministic reconstructor converts each captured viewport into schema-valid HF Frame pages and native layers honoring `DEC-010` (`childIds[0]` frontmost), plus responsive desktop vs mobile diff and 4-category honest diagnostics.
7. User inspects the **Import Preview modal**: Side-by-Side / Native Frame (rendered via real `CanvasEngine`) / Reference Screenshot, Layer Tree, Diagnostics, and Responsive differences.
8. On **Confirm Import**, persistence writes cleanly:
   - **`Create New HF Frame Document`**: writes asset files + atomic SQLite `tx.immediate()` inserting `documents`, `pages`, and `assets` (rolling back files on error), returning canonical `/files/frame/:uuid` (`formatProjectUrl`).
   - **`Insert into Current Page`**: writes asset files + inserts asset rows scoped to the target document and places reconstructed subtree via `placeWebToFrameNodes()` as **1 atomic Undo/Redo entry**.

---

## 2. Environment & Browser Automation Audit (`19.2`)

| Component | Audit Result | Notes |
|---|---|---|
| Browser Binary | `/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell` (`Chromium 155.0.8059.12`) | Preinstalled Playwright headless shell detected automatically by `detectBrowserAvailability()` (zero new npm packages needed) |
| Protocol Transport | Node.js `v22.24.0` native global `WebSocket` -> Chrome DevTools Protocol (`ws://127.0.0.1:...`) | Implemented zero-dependency CDP JSON-RPC client (`connectCdp`) |
| Process Isolation | Fresh per-capture `fs.mkdtempSync` `--user-data-dir`, `--headless`, `--mute-audio`, `--no-first-run`, `--js-flags=--max-old-space-size=256`, stripped minimal env (`PATH`, `HOME`, `TMPDIR`) | Guaranteed `proc.kill('SIGKILL')` and recursive temp dir cleanup in `finally` |
| Container Sandbox Flags | Launches with `--no-sandbox --disable-setuid-sandbox --disable-dev-shm-usage` | Required because this unprivileged Linux container lacks Chromium user-namespace/dev-shm privileges; production Linux hosts with unprivileged user namespaces enabled should harden sandbox configuration accordingly |
| Database / Dependencies | Zero Drizzle migrations (`7` tables unchanged); zero new packages in `package.json` | Existing `assets`, `documents`, `pages`, `audit_logs` tables reused cleanly |

---

## 3. UI3 Dark Entry Point & Import Preview UI (`19.1` & `19.7`)

### Modified / Added Frontend Files
- `apps/web/views/partials/tool-rail.ejs` — Refines left navigation tab (`data-leftnav-tab="html-to-design"`, accessible label `Web to Frame`, compact label `Web`).
- `apps/web/views/partials/left-sidebar.ejs` — Implements UI3 dark `#leftnav-panel-html-to-design` (`data-web-to-frame-panel`) with URL form, Desktop/Mobile checkboxes, loading state, inline error banner, Reopen Preview button, engine status badge, and **Zero AI / Deterministic** info note.
- `apps/web/views/partials/topbar.ejs` — Adds **`Web to Frame...`** (`menuAction: 'open-web-to-frame'`) immediately after **`Import image...`** without disturbing existing Image Import functionality.
- `apps/web/views/components/web-to-frame-modal.ejs` + `apps/web/views/pages/index.ejs` — CSP-compliant UI3 dark modal (`data-web-to-frame-modal`, zero inline `style=` / `on*=` / `<script>`) featuring:
  - Header with source URL, close button, and Viewports switcher (`Desktop 1440×900` / `Mobile 390×844`).
  - View mode switcher: **Side-by-Side**, **Native Frame**, and **Reference Screenshot**.
  - Live `<canvas data-wtf-native-canvas>` rendered by HF Frame's real **`CanvasEngine`** (`createCanvasEngine` + `createDocumentEngine` + `PreviewImageProvider`) alongside the reference screenshot `<img>`.
  - Summary metrics strip (Frames, Text, Images/Shapes, Assets, Diagnostics).
  - Right details tabs: **Layer Tree**, **Diagnostics** (Supported / Approximated / Unsupported / Failed Extraction), and **Responsive** (layout/height/flex/grid diff summary).
  - Footer: document title input, **Cancel** (`DELETE /api/web-to-frame/previews/:id`), **Insert into Current Page**, and **Create New HF Frame Document**.
- `apps/web/public/js/editor/webToFrame.js` — Client controller handling URL pre-validation, progress states, preview modal, live `CanvasEngine` preview rendering, Cancel, `new-document` creation + redirect, `current-page` subtree placement (`placeWebToFrameNodes` + `imageCache` preload + `layers:sync`), Dev Mode & Read-Only guards, and topbar/sidebar triggers (`web-to-frame:open` in `toolbar.js` and wired in `app.js`).
- `apps/web/public/css/editor.css` — UI3 dark styling for `.wtf-*` panel, modal, split preview, badges, layer tree, and responsive tabs.

---

## 4. Deterministic Extraction & Layout Reconstruction (`19.3`, `19.4`, `19.5`, `19.6`)

### Pure Engine (`packages/editor-core/src/webToFrame/`)
- `constants.js`:
  - `WEB_TO_FRAME_LIMITS`: `MAX_URL_LENGTH: 2048`, `MAX_DOM_NODES: 600`, `MAX_DOM_DEPTH: 24`, `MAX_PAGE_CAPTURE_HEIGHT: 6000`, `MAX_ASSETS_PER_IMPORT: 40`, `MAX_SINGLE_ASSET_BYTES: 2 MiB`, `MAX_TOTAL_ASSETS_BYTES: 12 MiB`, `MAX_REDIRECTS: 5`, `NAVIGATION_TIMEOUT_MS: 20000`, `TOTAL_CAPTURE_TIMEOUT_MS: 40000`, `PREVIEW_SESSION_TTL_MS: 600000` (`10` min), `MAX_PREVIEW_SESSIONS_PER_USER: 3`.
  - `WEB_TO_FRAME_VIEWPORTS`: `desktop` (`1440×900`) and `mobile` (`390×844`).
  - `DIAGNOSTIC_CATEGORIES`: `supported`, `approximated`, `unsupported`, `failedExtraction`.
- `colorAndStyle.js`:
  - Parses CSS `rgb()`, `rgba()`, `#RGB/#RRGGBB/#RRGGBBAA`, `color(srgb ...)`, `transparent`.
  - Parses `linear-gradient(...)` to HF Frame `GRADIENT_LINEAR`; flags `radial-gradient` / `conic-gradient` honestly as `approximated`.
  - Parses `box-shadow` into `DROP_SHADOW` / `INNER_SHADOW` effects; extracts individual side borders and `borderRadius` (`[tl, tr, br, bl]` / uniform radius / circle `ELLIPSE` detection).
  - Resolves CSS `fontFamily` stacks onto available HF Frame fonts (`mapCssFontFamily`), recording `approximated: i > 0` (`FONT_FALLBACK`) whenever the primary requested family falls back to a generic/secondary family.
- `layoutReconstructor.js`:
  - Converts each captured viewport into its own named HF Frame page (`Desktop (1440×900)` / `Mobile (390×844)`) wrapping extracted DOM/text/media layers inside a root `FRAME` so both viewports remain independently inspectable and editable.
  - Maps DOM primitives deterministically strictly using existing `DOCUMENT_SCHEMA_VERSION` node types:
    - Container elements (`DIV`, `SECTION`, `HEADER`, `MAIN`, `NAV`, `ARTICLE`, `BUTTON`, Flex/Grid wrappers) → `FRAME` (with `clipContent: true` on `overflow: hidden|clip|scroll|auto`, fill/stroke/effects/cornerRadius/bounds).
    - Direct DOM text runs measured via `Range.getBoundingClientRect()` → `TEXT` nodes via `@hf-fig/text-engine` (`normalizeTextData`) preserving fontSize, fontWeight, lineHeight, letterSpacing, color, alignment, and textDecoration.
    - `<img>` & extracted inline `<svg>` assets → `RECTANGLE` with `IMAGE` fill (`assetId` referencing validated & staged asset).
    - `HR` / divider borders → `LINE`; circular divs (`borderRadius >= 50%` and square/near-square) → `ELLIPSE`.
  - Preserves visual stacking order per **`DEC-010`**: browser paint order is inverted so the topmost CSS `zIndex` / later DOM sibling sits at `childIds[0]`.
  - Compares desktop vs mobile captures in `analyzeResponsiveComparison()` (bounding height ratio, flex `row`→`column` reflow, grid column changes, node count delta) and attaches transparent diagnostics.
  - `placeWebToFrameNodes()` inserts cloned page root frames onto an existing canvas page at a clean offset via `captureSubtreeSnapshot` + `createInsertSubtreeCommand` + `historyManager.record()`, guaranteeing **1-step Undo and 1-step Redo**.

---

## 5. Server Capture, Asset Sanitization & Security (`19.2`, `19.4`, `19.8`, `19.9`)

### Server Modules (`apps/server/src/`)
- `services/webToFrame/urlValidator.js`:
  - Allows strictly `http:` and `https:` schemes, ports `80` / `443`, and URL length `<= 2048`. Rejects credentials (`user:pass@`), single-label hostnames, `.local`/`.internal`/`.localhost`/`.localdomain`/`.lan`/`.home`, cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`, `metadata`), IPv4 private/loopback/link-local/CGNAT/reserved CIDRs, IPv6 `::1`, `fc00::/7`, `fe80::/10`, and `::ffff:` IPv4-mapped addresses.
  - Resolves DNS records prior to connection, rejects if *any* returned IP is restricted, and provides an IP-pinned `lookup` socket helper against DNS rebinding.
  - **Test-only local flag lock:** `allowLocalTestUrls` defaults to `false` and is strictly unreachable from HTTP endpoints (`webToFrameController.js` never forwards client flags).
- `services/webToFrame/captureEngine.js`:
  - Intercepts every browser request via CDP `Fetch.enable`, re-validates target URL & IP via `validatePublicWebUrl()`, and strips any `Cookie` / `Authorization` / `Proxy-Authorization` headers so captures never leak ambient credentials or pivot into internal networks.
  - Scrolls down stepwise to trigger lazy layout up to `MAX_PAGE_CAPTURE_HEIGHT` (`6000px`), waits for image settlement, captures DOM/computed style JSON + `Page.captureScreenshot` (JPEG preview reference), and terminates the Chromium process + temp `--user-data-dir` unconditionally.
- `services/webToFrame/assetExtractor.js`:
  - Re-validates image URLs (plus `data:image/*` decoding for inline backgrounds), validates raster magic bytes (`PNG`, `JPEG`, `WebP`, `GIF`), sanitizes `image/svg+xml` via `sanitizeSvgContent()` (stripping `<script>`, `on*`, `<foreignObject>`, `<iframe>`, `javascript:`, XXE DTDs), enforces per-asset (`2 MiB`), per-import (`12 MiB`), and count (`40`) limits, and deduplicates by SHA-256 digest.
  - Flags missing/corrupted/spoofed-MIME assets honestly in `diagnostics` (`failedExtraction`).
- `services/webToFrame/importService.js`:
  - Maintains owner-scoped in-memory `previewSessions` with automatic expiration (`10 min`) and max quota (`3` active sessions per user) — **preview never mutates SQLite or `storage/assets/`**.
  - On `confirm`:
    - `new-document`: writes staged buffers cleanly to `storage/assets/`, validates snapshot with `validateSerializedDocument()`, runs `sqlite.transaction().immediate()` inserting `documents` (`revision = 1`, `product = 'frame'`), `pages`, and `assets` + audit log (`web_to_frame_imported`), and unlinks any written files if validation/folder check/TX fails. Returns canonical `/files/frame/:uuid` (`formatProjectUrl(docId)`).
    - `current-page`: validates project ownership & non-trashed state + target `pageId`, writes & inserts staged assets bound to `targetProject.id`, and returns remapped subtree nodes for atomic 1-step Undo/Redo placement & standard autosave (`r(n)` + `409 REVISION_CONFLICT`).
- `controllers/webToFrameController.js` & `routes/apiRoutes.js`:
  - `GET /api/web-to-frame/status`
  - `POST /api/web-to-frame/preview` (`webToFrameRateLimiter`: max `12` requests/min per user+IP)
  - `GET /api/web-to-frame/previews/:previewId`
  - `GET /api/web-to-frame/previews/:previewId/assets/:assetId` (`Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`)
  - `DELETE /api/web-to-frame/previews/:previewId`
  - `POST /api/web-to-frame/confirm`
  - Protected by `requireAuth`, `requirePasswordChanged`, CSRF header + `Origin` verification, and strict `userId` ownership (`403 FORBIDDEN`).

---

## 6. Defect Caught During Stage 19 Verification

- **`BUG-19-01` — Non-Canonical `editorUrl` Returned on Confirm (`apps/server/src/services/webToFrame/importService.js`)**: Initial `confirmWebToFrameImport` (`mode: 'new-document'`) returned `editorUrl: /files/frame/${docId}` (`doc_<uuid>` prefix), which failed `isValidUuid()` (`404`) when navigating to `/files/frame/:uuid`. Fixed to use `formatProjectUrl(docId)` and `formatProjectUrlId(docId)` so confirmed documents open directly on canonical `/files/frame/:uuid` with `200 OK`.

---

## 7. Known Limitations (Honest Scope)

1. **Interactive Browser Visual Verification Pending:** While headless Chromium CDP capture, DOM extraction, screenshot capture, asset serving, and live `/login` SSR extraction (`Sign in — HF Frame`, `22` nodes) all executed cleanly, owner visual inspection inside the interactive editor workspace UI (`1440px`, modal preview canvas, confirm redirect, `current-page` Undo/Redo in browser) remains **Pending**.
2. **Unsupported / Skipped Dynamic Elements:** `<iframe/>`, `<video/>`, `<audio/>`, `<canvas/>`, `<object/>`, `<embed/>`, JS runtime behaviors, hover/focus pseudo-states, `position: fixed/sticky` pinning semantics, and external webfont binary file downloading are not natively recreated (logged honestly under `approximated` or `unsupported`).
3. **CSS Layout Approximations:** Complex multi-track `display: grid` templates and nested negative margins are positioned deterministically using measured computed bounding rectangles rather than full CSS Grid track constraints (`CSS_GRID_POSITIONED` diagnostic).
4. **Public Site Protections & Environment Sandbox:** External websites guarded by authentication walls, Cloudflare/bot challenges, or strict anti-headless heuristics cannot be captured cleanly. Furthermore, this container requires `--no-sandbox --disable-setuid-sandbox` for `chrome-headless-shell`.
5. **Height & Node Safety Caps:** Very long or dense pages truncate cleanly at `6000px` height / `600` DOM nodes (`PAGE_HEIGHT_CAPPED` / `DOM_NODE_LIMIT_REACHED` diagnostic) to preserve editor responsiveness and memory limits.

---

## 8. Verification Summary

| Check | Result | Notes |
|---|---|---|
| `node --test tests/stage19-web-to-frame.test.js tests/navigation-toolbar.test.js` | **`7/7` PASS** | SSRF/CIDR/IPv6/DNS-rebinding, CSS/DEC-010 reconstructor, CSRF/auth/rate/HTTP SSRF, real Chromium `155.0.8059.12` Desktop+Mobile capture, SHA-256 deduplication, SVG XSS stripping, cancel cleanup, `6000px` height cap, `/empty.html`, `new-document` atomic confirm, canonical `/files/frame/:uuid` `200`, `409 ASSET_IN_USE`, `409 REVISION_CONFLICT`, `current-page` 1-step Undo/Redo, rollback disk cleanup |
| Full `npm test` (`Node.js v22.24.0`, `59` suites) | **`334/334` PASS** (`0` fail, `0` skipped, `84,365.47 ms`) | Zero regressions across Stage 00–19 |
| `npm run lint` (`scripts/check-syntax.js`) | **PASS (`251` JS modules)** | Also verified `compile_applet` + `lint_applet` |
| Static EJS & Zero-AI Audits | **`63/63` EJS views `CSP_CLEAN`**; **`0` AI/LLM references** in Stage 19 | Verified via `stage17-qa-regression.test.js` + targeted grep |
| `npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit` | **`healthy: true`** (`SQLite 3.54.1`, `4` migrations, `7` tables, `4/4` storage files valid, `0` orphans) | Active DB (`documents: 1`, `pages: 1`, `assets: 3`) untouched |
| Live HTTP & Chromium Capture Check (`127.0.0.1:3000`) | `/api/health` `200`, `/api/web-to-frame/status` `401` (anon), `/static/js/editor/webToFrame.js` `200`, live `/login` Chromium capture `22` nodes | Port `3000` verified after server restart |
