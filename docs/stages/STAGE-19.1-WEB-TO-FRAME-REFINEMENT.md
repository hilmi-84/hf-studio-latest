# STAGE 19.1 — Web to Frame Reconstruction, Asset Extraction & Typography Refinement

**Project:** HF Studio / HF Frame  
**Version:** `0.16.0` (single authoritative source: root `/package.json`)  
**Parent Stage:** [Stage 19 — Web to Frame](./STAGE-19-WEB-TO-FRAME.md) (`Implementation Complete — Manual Visual Verification Pending`)  
**Stage:** `19.1`  
**Status:** **`Implementation Complete — Manual Visual Verification Pending`**  
**Date:** `2026-12-29`  
**Target Test Website:** `https://games.hfplays.com` (real headless Chromium `155.0.8059.12`)

> **Zero-AI Architecture Guarantee:** Stage 19.1 remains **100% deterministic engineering**. Zero AI APIs, LLMs, Vision Models, AI Agents, or external API keys were added. Zero new npm dependencies and zero database schema migrations were introduced.

> **Approval Policy:** Stage 19 and Stage 19.1 both remain **`Implementation Complete — Manual Visual Verification Pending`**. Only the project owner may mark either stage `Approved` after manual visual inspection in the browser UI.

---

## 1. Root Causes Identified

1. **Relative URL Rejection (`Invalid URL format. Include http:// or https://`)**  
   Asset references such as `/games/gta-6-pc-port/gta-6-pc-port-image-01` were passed straight to the absolute-URL validator instead of being resolved against the post-redirect `finalPageUrl` using the standard `URL` API (`new URL(ref, finalPageUrl).href`).
2. **Unsupported `image/avif` Format**  
   `games.hfplays.com` serves hero/card artwork as `image/avif`. The Stage 19 image allowlist, magic-byte detector, ISOBMFF dimension parser, upload/clipboard pipelines, and handoff extension mapper did not recognize AVIF.
3. **Custom Font Extraction & Persistence Missing (`Font "Space Grotesk" mapped to "Inter"`)**  
   Stage 19 mapped unknown font families to `Inter` and did not fetch `@font-face` / Google Fonts CSS2 stylesheets, validate WOFF2/WOFF/TTF/OTF binaries, deduplicate variable font weight ranges, persist fonts into document metadata/assets, or load them CSP-safely on the client.
4. **Flattened Multi-Style Text (`HF GAMES` split-color header/footer)**  
   Inline phrasing elements with mixed colors/weights/styles were not represented as flat range-based rich text runs inside a single editable `TEXT` node.
5. **Layout Metadata, Transition Settlement & Duplicate Diagnostics**  
   CSS Grid track metadata, sticky/fixed pinning metadata, `filter`/`backdrop-filter` metadata, and reduced-motion settlement were incomplete; failed image URLs were also reported twice (`assetExtractor` + `layoutReconstructor`).
6. **Three Additional Defects Caught During Live Verification & Regression Testing**
   - `layoutReconstructor.js` emitted nested `{ start, end, style: { fill } }` runs instead of flat `{ start, end, color }` runs expected by `@hf-fig/text-engine`, and `inspector.js` passed `node` instead of `node.text` and read/wrote `fill` instead of `color` (fixed).
   - Variable Google Fonts served multiple `@font-face` weight blocks pointing to the same WOFF2 binary; SHA-256 deduplication skipped later blocks and truncated weight ranges (`'400'` instead of `'400 700'`; fixed by merging weight ranges on hash hit).
   - Extensionless AVIF URLs lacked `.avif` filenames (`gta-6-pc-port-homepage` → `gta-6-pc-port-homepage.avif`; fixed in `deriveAssetNameFromUrl`).
   - `parseFontFaceRulesFromCss` regex accepted malformed unbalanced quotes like `'Bad;Injection'` (fixed with balanced-quote validation before `isSafeCustomFontFamily`).
   - `inspector.js:681` called `document.createElement('option')` when `typeof document !== 'undefined'`, breaking minimal mock-DOM tests (`tests/text-editor.test.js`); fixed by checking `typeof document.createElement === 'function'`.

---

## 2. Changes Implemented (Tasks A–G)

### Task A — Relative URL & Asset Resolution
- `/apps/server/src/services/webToFrame/urlValidator.js`: Removed unreachable duplicate IPv4-mapped branch in `isRestrictedIpv6`; added `resolveAssetUrl(rawRef, baseUrl)` using `new URL(trimmed, baseUrl.trim()).href` (handles absolute, root-relative, path-relative, protocol-relative, Unicode, encoded, and query-param URLs; preserves `data:`; rejects empty, `#`, `javascript:/vbscript:/blob:/file:/about:/chrome:`, non-http(s), and >`MAX_URL_LENGTH`); added optional `userAgent` parameter to `fetchSafelyWithLimits`.
- `/apps/server/src/services/webToFrame/captureEngine.js`: Returns post-redirect top-level `finalUrl`, extracts `imageCandidates` (`currentSrc`, `src`, lazy attributes `data-src`/`data-lazy-src`/`data-original`/`data-lazy`, `srcset`/`data-srcset`, `<picture><source srcset>`), and resolves CSS `backgroundImage` URLs.
- `/apps/server/src/services/webToFrame/assetExtractor.js`: Resolves every image and font reference via `resolveAssetUrl(ref, vpCapture.finalUrl || sourceUrl)` and re-validates every resolved URL through the existing SSRF + DNS IP-pinning validator.

### Task B — End-to-End Native `image/avif` Support
- `/apps/server/src/services/assetService.js`: Added `image/avif` to exported `ALLOWED_IMAGE_MIMES` and implemented strict ISOBMFF `ftyp` box validation (`isValidAvifBuffer`) inside `detectImageMimeFromMagicBytes` (never trusts file extensions or headers alone).
- `/apps/server/src/services/webToFrame/assetExtractor.js`: Added `image/avif` to `IMAGE_ACCEPT_HEADER`, added candidate fallback across `srcset`/lazy attrs, and appended validated extensions in `deriveAssetNameFromUrl`.
- `/apps/server/src/services/webToFrame/importService.js`: Added `image/avif` to `MIME_TO_EXT`.
- `/packages/editor-core/src/assets/imageImportOperations.js`, `/packages/editor-core/src/dev/devHandoffPackage.js`, `/apps/web/public/js/core/clipboard.js`, `/apps/web/public/js/components/graphicsInspector.js`, `/apps/web/views/partials/inspector/fill.ejs`, `/apps/web/views/partials/topbar.ejs`: Enabled end-to-end AVIF upload/paste validation, ISOBMFF `meta/iprp/ipco/ispe` dimension parsing, preview/canvas rendering, persistence, thumbnailing, and handoff export mapping.

### Task C — Custom Font Extraction, Deduplication & CSP-Safe Loading
- `/apps/server/src/services/assetService.js`: Exported `ALLOWED_FONT_MIMES` (`font/woff2`, `font/woff`, `font/ttf`, `font/otf`), added `detectFontMimeFromMagicBytes`, and extended `deleteUserAsset` to protect font assets referenced in `documents.metadata_json.customFonts` (`409 ASSET_IN_USE`).
- `/apps/server/src/services/webToFrame/captureEngine.js`: Awaits `document.fonts.ready` and extracts `@font-face`, `@import`, cross-origin font stylesheets, and loaded `document.fonts`.
- `/apps/server/src/services/webToFrame/assetExtractor.js`: Fetches public font CSS safely via `fetchSafelyWithLimits` with a modern Chromium `User-Agent` (so Google Fonts CSS2 returns WOFF2); exports hardened `parseFontFaceRulesFromCss(cssText, baseUrl)` with balanced-quote rejection; skips icon fonts and unused families; deduplicates by SHA-256 and merges variable font weight ranges (e.g., `400` + `700` → `'400 700'`).
- `/apps/server/src/services/webToFrame/importService.js`: Persists `stagedFonts` atomically with disk rollback for `new-document` and `current-page`; remaps `document.metadata.customFonts[].assetId`; registers custom font families before `validateSerializedDocument(remapped)`; exposes `fonts` (served via same-origin `/api/web-to-frame/previews/:previewId/assets/:tempAssetId`) and `uploadedFonts`.
- `/packages/document-engine/src/serialization.js`: Registers `metadata.customFonts` families during `migrateDocumentSchema` so saved custom fonts survive reopen.
- `/packages/editor-core/src/webToFrame/colorAndStyle.js`: Updated `mapCssFontFamily(rawFontFamily, importedFontFamilies)` returning `{ fontFamily, isCustomFont, approximated, original }`.
- `/apps/web/public/js/core/fontLoader.js` (**NEW**), `app.js`, `apps/web/public/js/editor/webToFrame.js`, `apps/web/public/js/pages/shareView.js`: CSP-safe `FontFace` loader restricted strictly to same-origin `/api/` URLs (zero external client font fetches).

### Task D — Native Rich Text Runs & Editor Support
- `/packages/text-engine/src/textRuns.js` (**NEW**), `validation.js`, `index.js`, `textSerialization.js`, `textOperations.js`, `textLayout.js`: Flat range-based rich text run engine (`{ start, end, color, opacity, fontFamily, isCustomFont, fontSize, fontWeight, fontStyle, letterSpacing, textDecoration, lineHeight }`), custom font registry (`isSafeCustomFontFamily`, `registerCustomFontFamilies`), `adjustTextRunsForEdit`, `applyStyleToTextRange`, and `getStyleStateForRange(textData, start, end)` returning `MIXED_RUN_STYLE = '__mixed__'`. Preserves uniform fast path and legacy compatibility (`normalizeTextData({ fontFamily: 'UnknownFont' }).fontFamily === 'Inter'`).
- `/packages/canvas-engine/src/shapeRenderer.js`: Renders `line.segments` with per-segment `ctx.font`, `ctx.fillStyle`, `letterSpacing`, underline, and strikethrough.
- `/packages/editor-core/src/webToFrame/layoutReconstructor.js`: Added `buildRichTextNodeData` emitting flat runs with `color` and `{ allowCustomFont: true }`.
- `/apps/web/public/js/editor/textEditor.js`: Clones/restores flat `previousRuns` on edit/cancel, exposes `getSelectionRange()`, emits `text-editor:selection-changed`.
- `/apps/web/public/js/components/inspector.js`: Dynamically appends custom font `<option>`s to `#prop-select-font-family` (guarded with `typeof document.createElement === 'function'`); overlays partial-selection `Mixed` state via `getStyleStateForRange(node.text, start, end)`; routes partial-selection changes through `updateTextRangeStyle` with Undo/Redo snapshot recording.

### Tasks E & F — Layout Semantics, Settlement & Honest Deduplicated Diagnostics
- `/packages/editor-core/src/webToFrame/colorAndStyle.js` & `layoutReconstructor.js`: Added `parseCssGridTracks`, `layoutMode: 'GRID'` with track counts/gaps, sticky/fixed `pinning` metadata, `sourceFilter`/`sourceBackdropFilter` metadata, eliminated duplicate `IMAGE_ASSET_UNAVAILABLE` entries when `failedAssetUrls.has(url)`, and deduplicated diagnostics globally.
- `/apps/server/src/services/webToFrame/captureEngine.js`: Emulates `prefers-reduced-motion: reduce`, progressive lazy-scroll (900px steps, max 8), waits for `document.fonts.ready` & `<img>` settlement (capped 2.5s), then resets to top.
- `/apps/web/public/js/editor/webToFrame.js`: Displays asset format breakdown stats in the preview diagnostics summary.

### Task G — Regression Tests
- `/tests/stage19-1-web-to-frame-refinement.test.js` (**NEW**, `6/6` PASS): Covers Task A URL/SSRF, Task B AVIF/ispe, Task C fonts/CSS parser security, Task D rich text + CanvasEngine + Undo/Redo + clipboard + legacy + round-trip, Tasks E & F Grid/Sticky/Fixed/Filter + dedupe, and end-to-end local Chromium capture w/ `withIsolatedServer` + variable WOFF2 dedup + in-use font delete protection.

---

## 3. Live Verification Metrics (`https://games.hfplays.com`)

Desktop (`1440×900`) & Mobile (`390×844`) capture via headless Chromium `155.0.8059.12`:
- **`finalUrl`:** `https://games.hfplays.com/` (`blocked: 0` subrequests)
- **Images:** `17/17` staged (`0` fetch failed, `0` validation failed, `3,507,719` bytes): **`4 image/avif`** (3840×2160 parsed via `ispe`, first file `gta-6-pc-port-homepage.avif`), `12 image/jpeg` (1280×720), `1 image/webp`
- **Custom Fonts:** `2/2` staged (`0` failed, `0` fallbacks): **`Inter`** (`weight: '400 700'`, `48,368` bytes `font/woff2`) and **`Space Grotesk`** (`weight: '500 700'`, `22,288` bytes `font/woff2`); all `217` text layers preserved as `Space Grotesk`
- **Rich Text:** `3` native editable rich text `TEXT` nodes (`HF GAMES` desktop header, desktop footer, mobile header) preserving `#FFFFFF` base + `#E58A45` accent run inside a single node
- **Document Totals:** `585` nodes (`312` frames, `217` text, `3` richText, `30` image fills, `0` SVG, `26` shapes); `14` CSS Grid containers (`layoutMode: 'GRID'`), `5` Sticky/Fixed elements (`pinning`)
- **Diagnostics:** `0` `Invalid URL format`, `0` AVIF unsupported, `0` `FONT_FALLBACK`, `0` `failedExtraction`; `VALID_SCHEMA: true []`

---

## 4. Security Audit Summary

- All relative URLs are resolved strictly through `new URL(ref, finalPageUrl).href` and re-validated via the SSRF guard (DNS IP pinning, private/loopback/link-local/metadata/CGNAT blocking, redirect revalidation, subrequest `Fetch.enable` guard, Cookie/Authorization stripping, port 80/443 restriction, timeouts & size caps).
- Binary validation checks real signatures: ISOBMFF `ftyp` box for AVIF and `wOF2`/`wOFF`/`OTTO`/`\x00\x01\x00\x00`/`true` for fonts; extensions/headers alone are never trusted.
- `parseFontFaceRulesFromCss` rejects unbalanced quotes prior to `isSafeCustomFontFamily` validation.
- Client `fontLoader.js` strictly restricts `FontFace` loads to same-origin `/api/` paths (zero external client fetches; CSP `font-src 'self'` preserved).
- `assetController.js`, `webToFrameController.js`, and `shareController.js` serve font MIME types with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store` / `no-store`.
- Document-scoped font assets are protected by `409 ASSET_IN_USE` deletion checks and ownership isolation.

---

## 5. Verification Summary

| Check | Result | Notes |
|---|---|---|
| `node --test tests/stage19-1-web-to-frame-refinement.test.js` | **`6/6` PASS** | URL/SSRF, AVIF/ispe, fonts/CSS parser, rich text/Undo/Redo/clipboard/CanvasEngine/legacy, Grid/Sticky/Fixed/Filter/dedupe, local Chromium E2E |
| `node --test tests/text-engine.test.js tests/stage19-web-to-frame.test.js` | **`7/7` PASS** | Real Chromium Stage 19 + text-engine backward compat |
| `node --test tests/text-editor.test.js` | **`2/2` PASS** | Fixed mock-DOM `document.createElement` guard in `inspector.js:681` |
| Full `npm test` (`60` test files, `340` tests) | **`339/340` PASS** *(post-fix)* | `338/340` pre-fix (`inspector.js:681` now passes). Sole remaining failure: `tests/stage18-6-image-crop-topbar.test.js:70` expects `engines.node === '>=26.15.1'`, whereas Turn-1 AI Studio Node 22 import migration set `'>=22.0.0'` |
| `node scripts/check-syntax.js` (`lint_applet`) | **PASS (`254` JS modules)** | Also co-executed with `compile_applet` |
| EJS CSP & Zero-AI Static Audit | **`63/63` EJS views `CSP_CLEAN`**; **`0` AI hits** | `0` inline `style=`, `0` inline `on*=` |
| `npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit` | **`healthy: true`** | `SQLite 3.54.1`, `4` migrations, `7` tables, `0` orphans, `0` invalid JSON |

---

## 6. Known Limitations

1. **Manual Browser Visual Review Pending:** Side-by-side visual screenshot inspection inside the live interactive editor UI remains **Pending**.
2. **External Font Axis Limits:** Google Fonts serves `Space Grotesk` Latin axis weights `500 700` (not `400` or `800`).
3. **Node.js `engines.node` Mismatch:** Turn 1 import migration configured `package.json` `engines.node: ">=22.0.0"` for the active AI Studio Node 22 runtime, causing Stage 18.6's historical config assertion (`>=26.15.1`) to report 1 mismatch.
4. **Stage 19 Operational Caps Preserved:** `6000px` height / `600` DOM node limits and container `--no-sandbox` flag remain unchanged.
