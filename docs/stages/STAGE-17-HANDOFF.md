# STAGE 17 — Environment Handoff Checkpoint (Helium ↔ Hydrogen)

**Project:** HF Studio (`HF Frame`)  
**Stage:** 17 — Quality Assurance  
**Version:** `0.15.0`  
**Date:** 2026-12-29  
**Originating Environment:** Google AI Studio — Helium  
**Target Environment:** Hydrogen / Local Browser Verification Environment  
**Status:** **`Approved`** *(Owner approval recorded; Stage 18 implemented)*

---

## 1. Handoff Purpose

Provide an exact, self-contained synchronization checkpoint from Stage 17 QA verification (`304/304` PASS). *(Note: Stage 17 has since been **`Approved`** by the project owner, and Stage 18 / Stage 18.5 Developer Mode have been implemented cleanly while preserving `/app/applet/storage/hf-studio.db`.)*

## 2. Current Verified Repository Snapshot

- **Package Version:** `0.15.0` (`package.json` unchanged; zero added npm packages)
- **Runtime:** Node.js `v22.24.0`, Express `^4.21.2`, EJS `^7.0.2`, SQLite `3.54.1` (`better-sqlite3 ^13.2.0`), Drizzle ORM `^0.45.4`
- **Automated Suite:** **`304 / 304` PASS** across **`55`** `tests/*.test.js` files (`0` fail, `0` skipped, `38,944.36 ms`)
- **Syntax / Build / Lint:** **`224`** JS modules syntax-verified (`npm run lint`, `npm run build`, `compile_applet`, `lint_applet`)
- **Views & CSS:** **`60`** `.ejs` views (`CSP_CLEAN`: `0` inline `style=`, `0` inline `on*=`, `0` unsafe raw `<%-`), **`20`** `.css` files
- **Database State:** `/app/applet/storage/hf-studio.db` untouched (`healthy: true`, `WAL`, `FK: true`, `4` SQL migrations `0000`–`0003`, `7` tables, `0` invalid JSON, `0` orphan/dangling files)

## 3. Changes Applied in Stage 17

1. **`apps/web/views/pages/files.ejs` (`BUG-17-01` Fixed):** Escaped parent folder breadcrumb `data-folder-id` and `data-folder-name` attributes using `<%=` instead of raw `<%-`, closing quote-breakout attribute injection.
2. **`tests/stage17-qa-regression.test.js` (Added — `6` tests):** Full QA regression coverage across `BUG-17-01`/EJS CSP hygiene, cross-feature Scenarios `A–F`, SVG HTML-spoof `400` + sanitization `201` + sandbox CSP + `409 ASSET_IN_USE` + tenant/CSRF isolation, Stage 16.7 routing/fallback, full keyboard shortcut & ARIA isolation matrix, `1,600`/`3,000`-node virtualization (`28` mounted rows), SQLite round-trips, and isolated migration DDL rollback.
3. **Documentation Updated:** Added `docs/stages/STAGE-17.md` & `docs/stages/STAGE-17-HANDOFF.md`; updated `docs/ROADMAP.md`, `docs/FULL/FULL-ROADMAP.md`, `docs/CHANGELOG.md`, `docs/FULL/FULL-CHANGELOG.md`, `docs/TESTING.md`, and `docs/FULL/FULL-TESTING.md`.

## 4. Known Defect Summary

- **Fixed:** `BUG-17-01` (`apps/web/views/pages/files.ejs:175-186`) — verified fixed at both static template level and runtime HTTP response (`Test 1` of `tests/stage17-qa-regression.test.js`).
- **Open Functional Defects:** `0` known backend/engine bugs.

## 5. Upstream Approval Blockers (Must Remain Unapproved Until Verified)

Do **NOT** approve Stage 17 until the following upstream stages clear their manual/visual approval gates:
- **Stage 14.2** (`Ready for Review`)
- **Stage 15 / 15.8 / 15.9** (`Implementation Complete — Manual Visual Verification Pending`)
- **Stage 16.5** (`Implementation Complete — Manual Visual Verification Pending`)
- **Stage 16.6** (`Implementation Complete — Manual Visual Verification Pending`)
- **Stage 16.6.1** (`Implementation Complete — Manual Visual Verification Pending`)
- **Stage 16.7** (`Implementation Complete — Manual Visual Verification Pending`)

## 6. Environment Limitation (`NO_HEADLESS_BROWSER`)

- Helium container has **no Playwright / Chromium binary**.
- All HTTP, SQLite, JS ESM, W3C `SVGSVGElement` mock, and mock-DOM virtualization tests passed deterministically, **but live Chromium paint, FPS/LCP/TTI, GPU pixel checks, and interactive drag visual verification remain `Pending`**.

## 7. Quick Verification Commands for Next Session

Run read-only safety and regression baseline first:
```bash
npm test
npm run lint
npm run db:check
npx drizzle-kit check
npm run db:storage-audit
```
Expected baseline: `304/304` pass (`55` files), `224` JS modules verified, `healthy: true` (`4` migrations, `7` tables).

## 8. Database Protection Rules for Target Session

- Active database path: `/app/applet/storage/hf-studio.db`
- **NEVER** delete, overwrite, or run destructive tests against `storage/hf-studio.db` or `storage/backups/`.
- Always use isolated temp DBs (as modeled in `tests/helpers/testServer.js` and `tests/stage17-qa-regression.test.js`).

## 9. Live Server Endpoints Verified

Running server on `http://127.0.0.1:3000`:
- `GET /api/health` -> `200 OK` (`no-store`, CSP)
- `GET /` -> `200 OK` (`no-store`, CSP)
- `GET /login` -> `200 OK` (`no-store`, CSP)
- `GET /files`, `/files/frame/`, `/files/frame`, `/files/frame/:uuid` -> `302 /login?next=...#` (`no-store`, CSP) when unauthenticated; `200 OK` when authenticated.

## 10. Large-Document & Memory Baseline

Measured under `node --expose-gc` (`v22.24.0`):
- `1,600` nodes (`100×15`): Layers `29.39 ms` (`28` mounted rows), Canvas render `8.04 ms`, Hit-test `0.06 ms`, Serialize `15.59 ms` (`818.3 KB`), Warmed 500-cycle GC delta **`+45 KB`**.
- `3,000` nodes (`150×19`): Layers `40.44 ms` (`28` mounted rows), Canvas render `6.79 ms`, Hit-test `0.04 ms`, Serialize `25.41 ms` (`1,538.2 KB`).

## 11. Security Invariants Verified

- `60/60` EJS views clean (`0` inline `style=`, `0` inline `on*=`, `0` unsafe raw `<%-`).
- SVG spoofs (`<body` HTML tags) return `400`; allowed SVGs sanitize `<script>`/`<foreignObject>`/`onload=`/`javascript:` and serve with `Content-Security-Policy: ... sandbox`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.
- Protected assets & projects enforce strict owner isolation (`403`/`404`) and CSRF/`Origin` validation (`403`).

## 12. Manual Chromium Walkthrough Focus Areas

1. Drag objects on canvas (`100%`, `25%`, `400%` zoom) verifying Smart Alignment Guides (`#ff3e7f`/`#ff7849`/`#c084fc`) appear (`removeAttribute('hidden')` fix), snap cleanly, bypass on `Alt`, and disappear cleanly on release/nudge/`Escape`.
2. Inspect dimension labels near rotated boxes and frame edges for zero overlap with handles/toolbars.
3. Verify `/files` vs `/files/frame/` Stage 16.7 views, `+ Create`, `Product Filter`, breadcrumb folder w/ quotes `"`, and back-link preservation.
4. Verify Prototype handles (`+16px` offset), preview & player wheel scrolling (`none`/`horizontal`/`vertical`/`both`), and 1-flow-per-frame overwrite.

## 13. Responsive Breakpoints to Visually Confirm

- Desktop `1440×900`
- Laptop `1280×800`
- Tablet `1024×768`
- Mobile `360×800` (Landing, Login, Files Workspace, Prototype Player, Share View)

## 14. Gate Transition Checklist

- [ ] Upstream Stages `14.2`, `15–15.9`, `16.5`, `16.6`, `16.6.1`, `16.7` visually verified & `Approved`.
- [ ] Stage 17 Section 14 checklist verified in live browser (`0` console/CSP/visual issues).
- [ ] Mark Stage 17 `Approved` in `STAGE-17.md`, `ROADMAP.md`, and `FULL-ROADMAP.md`.

## 15. Recommended Next Milestone After Approval

With Stage 17 **`Approved`**, development proceeded per the updated official roadmap to **Stage 18 — Developer Mode & Design Handoff** ([`STAGE-18.md`](./STAGE-18.md)) and **Stage 18.5 — Developer Mode & Editor UI Refinement** ([`STAGE-18.5.md`](./STAGE-18.5.md)), preceding the separate **Beta Release Readiness** gate (**Closed Beta → Open Beta**). **Stage 19 — HTML to Design Importer** ([`STAGE-18-HTML-TO-DESIGN.md`](./STAGE-18-HTML-TO-DESIGN.md)) and **Stage 20 — AI Design Agent System** ([`STAGE-19-AGENT-SYSTEM.md`](./STAGE-19-AGENT-SYSTEM.md)) remain **`Planned`** and untouched.
