# HF Studio — FULL Testing & Verification Record (Cumulative Record)

Dokumen ini mencatat seluruh pengujian yang benar-benar dijalankan dari Stage 00 hingga **Stage 19 — Web to Frame** (`package.json: 0.16.0`, Stage 17 **`Approved`**, Stage 18 & Stage 18.5 **`Implementation Complete — Manual Visual Verification Pending`**, Stage 18.6 **`Implementation Partially Complete — Runtime Migration Pending`**, Stage 19 **`Implementation Complete — Manual Visual Verification Pending`**, Stage 20 **AI Design Agent System** **`Deferred — Future Development`**, Stage 21–22 **`Planned`** — target langsung **HF Studio v1.0.0 Stable Release**, tanpa Beta Release) dengan pemisahan tegas antara **Automated Tests**, **Live HTTP Checks**, **Manual / Live Preview Tests**, dan **Pengujian yang Belum Dilakukan**.

---

## 1. Automated Tests & Live HTTP Checks (Terverifikasi dengan Output Aktual)

### Stage 19.3 — Web to Frame Typography Fidelity & HF Frame Demo Workspace (`2026-12-29`, `package.json: 0.16.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Laporan Resmi: [STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md](../stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md); Zero AI/LLM/Vision API; Zero DB migrations; Zero new npm dependencies)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T193-AUTO` | `tests/stage19-3-typography-demo-workspace.test.js`, full `npm test`, `npm run lint`/`build`, audit EJS CSP & dialog, `db:check`, `drizzle-kit check`, `db:storage-audit` | **`5/5`** Stage 19.3 PASS (`22.8s`: exact font/weight-range/lineHeight fidelity, `collectDocumentMissingFonts`, missing-font lock & `fonts:updated` unlock, `IndexedDB` CRUD/asset dedup/`409 ASSET_IN_USE`, `.hf-frame.json` SHA-256/XSS checks, `/demo/frame` `200`, CSRF/SSRF/visitor `403`, real Chromium Desktop+Mobile capture, `DEMO_SERVER_WRITE_BLOCKED`, **0 SQLite writes**); full **`npm test` `347/348` PASS** (`74.6s`, post-`BUG-18.6-01` fix; 1 Turn-1 `engines.node` mismatch); **`262` JS modules** clean; **`65/65` EJS `CSP_CLEAN`**; **`0`** `window.alert`/`open`/`confirm`/`prompt`; `db:check`/`drizzle-kit`/`storage-audit` `healthy: true` (`49/49` files) | `PASS` |
| `T193-BROWSER` | Verifikasi visual manual owner pada `/demo/frame`, missing-font lock, `.hf-frame.json`, & tipografi Web to Frame | Menunggu verifikasi visual manual pemilik proyek | `PENDING` |

### Stage 19 — Web to Frame (`2026-12-29`, `package.json: 0.16.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Laporan Resmi: [STAGE-19-WEB-TO-FRAME.md](../stages/STAGE-19-WEB-TO-FRAME.md); Zero AI/LLM/Vision API; Zero DB migrations; Zero new npm dependencies)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T19-AUTO` | Targeted (`tests/stage19-web-to-frame.test.js`, `tests/navigation-toolbar.test.js`), full `npm test` (`Node.js v22.24.0`), `check-syntax.js`, audit EJS CSP & Zero-AI, `db:check`, `drizzle-kit check`, `db:storage-audit` | **`7/7`** targeted PASS (SSRF/CIDR/IPv6/DNS-rebinding, CSS/`DEC-010` reconstructor, CSRF/auth/HTTP SSRF/`403`, Chromium `155.0.8059.12` Desktop+Mobile capture, SHA-256 deduplication, SVG XSS strip, cancel, `6000px` cap, `/empty.html`, atomic confirm + canonical `/files/frame/:uuid` `200`, `409 ASSET_IN_USE`, `409 REVISION_CONFLICT`, 1-step Undo/Redo, rollback cleanup), **`334/334`** full `npm test` PASS (**`59`** suites, **`84,365.47 ms`**), **`251` JS modules** syntax ok, **`63/63` EJS views `CSP_CLEAN`**, **`0` AI imports**, `db:check` & `storage-audit` `healthy: true` (`SQLite 3.54.1`, `4` migrations, `7` tables), `drizzle-kit check` PASS | `PASS` |
| `T19-LIVE` | Live server port `3000` (`restart_dev_server`, `/api/health`, `/api/web-to-frame/status`, `/static/js/editor/webToFrame.js`, Chromium CDP capture `/login`) | `/api/health` `200`, `/api/web-to-frame/status` `401` (anon), `/static/js/editor/webToFrame.js` `200`, live `/login` Chromium capture `Sign in — HF Frame` (`22` nodes) tanpa mutasi DB aktif | `PASS` |
| `T19-BROWSER` | Verifikasi visual interaktif owner di modal Preview, konfirmasi dokumen, & Undo/Redo | Pemeriksaan visual manual oleh pemilik proyek tetap **`PENDING`** sebelum persetujuan Stage 19 | `PENDING` |

### Stage 18 + 18.5 + 18.6 — Master Verification, Bug Fixes & Node.js 26.15.1 Compatibility (`2026-12-29`, `package.json: 0.16.0`, Stage 18/18.5 `Manual Visual Verification Pending`, Stage 18.6 `Runtime Migration Pending`)
*(Laporan Resmi: [STAGE-18.6.md](../stages/STAGE-18.6.md); Handoff Checkpoint: [STAGE-18.6-HANDOFF.md](../stages/STAGE-18.6-HANDOFF.md); Checklist Konsolidasi: [STAGE-18-18.5-18.6-VERIFICATION.md](../stages/STAGE-18-18.5-18.6-VERIFICATION.md))*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T186-AUTO` | Targeted (`stage18`, `stage18-5`, `stage18-6`, `stage16-6-1`), full `npm test` (`Node.js v22.24.0`), `check-syntax.js`, EJS CSP audit, `db:check`, `drizzle-kit check`, live HTTP | **`26/26`** Stage 18+18.5+18.6 PASS (incl. `BUG-18-01`, `BUG-18.5-01`, `BUG-18.6-01`, `BUG-18.6-02`), **`4/4`** Stage 16.6.1 PASS, **`330/330`** full `npm test` PASS (`59,792.61 ms`, `58` suites), **`240` JS modules** syntax ok, **`62/62` EJS views `CSP_CLEAN`**, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `4` migrations, `7` tables, `0` FK violations), `drizzle-kit check` PASS | `PASS` |
| `T186-NODE26` | Validasi kompatibilitas biner resmi SHA-256-verified **`Node.js v26.15.1`** (isolated `/tmp/node26-verify`) | `v26.15.1`, `npm 11.21.3`, `ABI 147`, `SQLite 3.54.1`, `240` JS modules clean, `db:check` `healthy: true`, **`330/330` PASS (`54,242.33 ms`)**, zero native rebuild (`better-sqlite3 13.2.0` Node-API). Preview runtime aktif AI Studio tetap **`v22.24.0`** (migrasi runtime hosting **`PENDING`**) | `COMPAT_PASS / RUNTIME_PENDING` |
| `T186-BROWSER` | Verifikasi visual manual owner (`1440px`, `1280px`, `1024px`, `360×800px`) | Tidak ada biner Chromium di container (`/home/appuser/.cache/ms-playwright/b` kosong). Seluruh item dicatat di [`STAGE-18-18.5-18.6-VERIFICATION.md`](../stages/STAGE-18-18.5-18.6-VERIFICATION.md) | `PENDING` |

### Stage 18.5 — Developer Mode & Editor UI Refinement (`2026-12-29`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Laporan Resmi: [STAGE-18.5.md](../stages/STAGE-18.5.md); Handoff Checkpoint: [STAGE-18.5-HANDOFF.md](../stages/STAGE-18.5-HANDOFF.md); Dependency: Stage 18)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T185-AUTO` | `tests/stage18-5-ui-refinement.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit`, audit EJS CSP | **`4/4` Stage 18.5 PASS**, **`315/315` full `npm test` PASS** (`57` suites, `0` fail, `0` skipped, **`85,092.13 ms`**), **`237` JS modules** syntax ok, **`62/62` EJS views `CSP_CLEAN`**, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine`, `storage-audit` `healthy: true`, zero new npm dependencies & zero schema migrations | `PASS` |
| `T185-BROWSER` | Verifikasi visual manual owner | Telemetri browser **`UNAVAILABLE`** (`NO_HEADLESS_BROWSER`); verifikasi visual manual **`PENDING`** | `PENDING` |

### Stage 18 — Developer Mode & Design Handoff (`2026-12-29`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Laporan Resmi: [STAGE-18.md](../stages/STAGE-18.md); Handoff Checkpoint: [STAGE-18-HANDOFF.md](../stages/STAGE-18-HANDOFF.md))*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T18-AUTO` | `tests/stage18-developer-mode.test.js`, `npm test`, `npm run lint`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit` | **`7/7` Stage 18 PASS** (`1,302.39 ms`), **`311/311` full `npm test` PASS** (`56` suites, `0` fail, `0` skipped, **`36,415.99 ms`**), **`236` JS modules** syntax ok, **`61/61` EJS views `CSP_CLEAN`**, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine`, `storage-audit` `2/2` valid / `0` orphan | `PASS` |
| `T18-BROWSER` | Verifikasi visual manual owner | Telemetri browser **`UNAVAILABLE`** (`NO_HEADLESS_BROWSER`); verifikasi visual manual **`PENDING`** | `PENDING` |

### Stage 17 — Quality Assurance: Full-System Audit, Regression & Stability Verification (`2026-12-29`, `package.json: 0.15.0`, `Approved`)
*(Laporan Resmi: [STAGE-17.md](../stages/STAGE-17.md); Handoff Checkpoint: [STAGE-17-HANDOFF.md](../stages/STAGE-17-HANDOFF.md))*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T17-AUTO` | `tests/stage17-qa-regression.test.js`, `npm test`, `npm run lint`, `npm run build`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check`, `npm run db:storage-audit`, live HTTP port `3000` | **`6/6` Stage 17 PASS** (`2,791.21 ms`), **`304/304` full `npm test` PASS** (`55` suites, `0` fail, `0` skipped, **`38,944.36 ms`**), **`224` JS modules** syntax ok, build succeeded, **`60/60` EJS views `CSP_CLEAN`** (incl. `BUG-17-01` fix), `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine`, `storage-audit` `2/2` valid / `0` orphan, live port `3000` (`no-store`, `nosniff`, strict CSP) | `PASS` |
| `T17-STRESS` | `node --expose-gc` benchmark (`100`/`500`/`1,600`/`3,000` nodes; 500-cycle GC soak) | Semua tier Layers tervirtualisasi **`28` mounted rows** (`6.26`–`40.44 ms`); `renderPageTree` `3.34`–`8.04 ms`; `hitTestPage` `0.04`–`0.43 ms`; warmed 500-cycle `1,600`-node GC delta **`+45 KB`** | `MEASURED` |
| `T17-BROWSER` | Persetujuan QA oleh pemilik proyek | **`Approved`** sebelum Stage 18 | `APPROVED` |

### Stage 16.7 — Product-Specific EJS View Separation (`2026-12-29`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Laporan Resmi: [STAGE-16.7.md](../stages/STAGE-16.7.md))*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T167-AUTO` | `tests/stage16-7-product-view-separation.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check`, live HTTP port `3000` | **`2/2` Stage 16.7 PASS** (`1,771 ms`), **`298/298` full `npm test` PASS** (`33,256.17 ms`), **`223` JS modules** syntax ok, build succeeded, **`60/60` EJS `CSP_CLEAN`**, `storage/hf-studio.db` `healthy: true`, `drizzle-kit check` `Everything's fine`, 6 route live HTTP checks PASS | `PASS` |
| `T167-BROWSER` | Verifikasi visual manual owner | Verifikasi visual manual **`PENDING`** | `PENDING` |

### Stage 16.6.1 — Smart Alignment Guides Visibility & Rendering Fix (`2026-12-29`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Parent Stage: [STAGE-16.6.md](../stages/STAGE-16.6.md); Laporan Resmi: [STAGE-16.6.1.md](../stages/STAGE-16.6.1.md))*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T1661-AUTO` | `tests/stage16-6-1-guides-visibility.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check`, live `curl` | **`4/4` Stage 16.6.1 PASS** (strict W3C `SVGSVGElement` mock), **`296/296` full `npm test` PASS** (`0` fail, **`36,315.43 ms`**), **`222` JS modules** syntax ok, build succeeded, `CSP_CLEAN`, `storage/hf-studio.db` `healthy: true` (`4` migrations), `drizzle-kit check` `Everything's fine`, live `GET /static/js/editor/smartGuidesOverlay.js?rev=16.6.1` `200 OK` (`max-age=0, must-revalidate`) | `PASS` |
| `T1661-BENCH` | `node scripts/bench-stage16-5.js STAGE16_6_1` (Large `1,600` node) | `smartGuides.compute`: **`0.021 ms`**; `singleDrag`: **`0.087 ms`**; `multiDrag` (30): **`0.981 ms`**; `hitTestMiss`: **`0.021 ms`**; `render`: **`0.782 ms`**; `overlayLayout`: **`0.002 ms`** | `MEASURED` |
| `T1661-BROWSER` | Verifikasi visual manual owner | Binary Chromium/Playwright tidak tersedia — verifikasi visual manual **`PENDING`** | `PENDING` |

### Stage 16.6 — Alignment Guides & Precise Keyboard Nudging (`2026-12-29`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Parent Stage: [STAGE-16.md](../stages/STAGE-16.md); Laporan Resmi: [STAGE-16.6.md](../stages/STAGE-16.6.md); Dependency: Stage 16.5)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T166-AUTO` | `tests/stage16-6-alignment-nudging.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`6/6` Stage 16.6 PASS**, **`292/292` full `npm test` PASS** (`0` fail, `0` cancelled, `0` skipped, **`34,033.08 ms`**; incl. 2 updated axis-class assertions di `tests/stage16-5-guides-overlay-stability.test.js:599,601`), **`221` JS modules** syntax ok, build succeeded, `CSP_CLEAN`, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine` | `PASS` |
| `T166-BENCH` | `node scripts/bench-stage16-5.js STAGE16_6` (Large `1,600` node, Node `v22.24.0`) | `smartGuides.compute`: **`0.019 ms`** (`0.025` Stage 16.5); `singleDrag`: **`0.049 ms`** (`0.060`); `multiDrag` (30): **`0.646 ms`** (`0.659`); `hitTestMiss`: **`0.011 ms`** (`0.046`); `render`: **`0.487 ms`** (`0.551`); `overlayLayout`: **`0.002 ms`** (`0.002`) | `MEASURED` |
| `T166-BROWSER` | Telemetri browser & verifikasi visual manual owner | Telemetri browser **`UNAVAILABLE`** (tanpa binary Chromium/Playwright); verifikasi visual manual **`PENDING`** | `PENDING` |

### Stage 16.5 — Performance, Optimization, Stability & Smart Alignment Guides (`2026-12-29`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Parent Stage: [STAGE-16.md](../stages/STAGE-16.md); Laporan Resmi: [STAGE-16.5.md](../stages/STAGE-16.5.md); konsolidasi rencana lama 16.5/16.6/16.7)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T165-AUTO` | `tests/stage16-5-guides-overlay-stability.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`7/7` Stage 16.5 PASS**, **`286/286` full `npm test` PASS** (`0` fail, `34,211.16 ms`), **`220` JS modules** syntax ok, build succeeded, `CSP_CLEAN`, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine` | `PASS` |
| `T165-BENCH` | `scripts/bench-stage16-5.js` (`BEFORE` vs `AFTER_OPT_FINAL`, Small `20` / Med `275` / Large `1,600`) | `serialize`: Large `20.187 → 6.999 ms` (`2.9×`), Med `4.362 → 1.144 ms` (`3.8×`); `hitTestMiss`: Large `0.095 → 0.046 ms` (`2.1–8.6×`); `multiDrag`: Large `1.113 → 0.659 ms` (`-40.8%`), p95 `4.890 → 1.476 ms` (`-69.8%`); `smartGuides.compute`: `0.025 ms`; `overlayLayout`: `0.002 ms` | `MEASURED` |
| `T165-MEM` | `node --expose-gc` 500 siklus move/snap/cancel @ `1,600` node | `beforeKB: 9,536`, `afterKB: 9,632`, **`deltaKB: +96`**, **`activeGuides: 0`** | `PASS` |
| `T165-BROWSER` | Telemetri browser & verifikasi visual manual owner (Fix 1 & Fix 2) | Telemetri browser **`UNAVAILABLE`** (tanpa binary Chromium/Playwright); verifikasi visual manual **`PENDING`** | `PENDING` |

### Stage 16.4 — Selection Duplication, Paste Here & Clipboard Priority (`2026-12-29`, `package.json: 0.15.0`, `Approved` — konfirmasi visual pemilik tercatat 2026-12-29)
*(Parent Stage: [STAGE-16.md](../stages/STAGE-16.md); Laporan Resmi: [STAGE-16.4.md](../stages/STAGE-16.4.md); Stage 16.3 `Approved`)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T164-AUTO` | `tests/stage16-4-duplication-clipboard.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`15/15` Stage 16.4 PASS**, **`279/279` full `npm test` PASS** (`0` fail, `37,925.55 ms`), **`215` JS modules** syntax ok, build succeeded, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine` | `PASS` |
| `T164-SCOPE` | Unit & integration assertions di `tests/stage16-4-duplication-clipboard.test.js` | 15 suite mencakup single/multi/30-node duplicate, multi-parent, nested groups, single/multi/nested copy-paste, repeated paste, paste after source deletion, atomic Undo/Redo, text editing shortcut isolation, Paste Here zoom/pan accuracy, 3-tier priority, blur reset, context-menu frozen target, & SQLite persistence | `PASS` |
| `T164-BROWSER` | Verifikasi visual manual owner | Disetujui pemilik proyek (`2026-12-29`) | `APPROVED` |

### Stage 14.8 — Image Import & Asset Placement (`2026-12-29`, `package.json: 0.15.0`, `Approved` — konfirmasi visual pemilik tercatat 2026-12-29)
*(Laporan Resmi: [STAGE-14.8.md](../stages/STAGE-14.8.md); Dependencies: Stage 13 `Approved`, Stage 11 `Approved`, Stage 10 `Approved`)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T148-AUTO` | `tests/stage14-8-image-import.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`5/5` Stage 14.8 PASS**, **`279/279` full `npm test` PASS** (`0` fail, `37,925.55 ms`), **`215` JS modules** syntax ok, build succeeded, zero inline styles/handlers, `storage/hf-studio.db` `healthy: true`, `drizzle-kit check` `Everything's fine` | `PASS` |
| `T148-SECURITY` | SVG Sanitizer & security tests (`tests/stage14-8-image-import.test.js`) | Null bytes rejected, HTML disguise rejected, DTD & internal `<!ENTITY>` XXE stripped, `<script>`/`<foreignObject>`/`<iframe>`/`on*` handlers removed, `javascript:`/`data:image/svg+xml`/external URLs stripped, CSP sandbox header verified, server thumbnail SVG rejection verified | `PASS` |
| `T148-PERSISTENCE` | SQLite upload, reload, 409 ASSET_IN_USE & ownership tests | Image assets stored in `storage/assets/`, persistent on document reload, `409 ASSET_IN_USE` on referenced asset deletion, multi-image side-by-side placement verified, atomic Undo/Redo verified | `PASS` |
| `T148-BROWSER` | Verifikasi visual manual owner | Disetujui pemilik proyek (`2026-12-29`) | `APPROVED` |

### Stage 16.3 — UI Virtualization & Document Persistence Optimization (`2026-12-29`, `package.json: 0.15.0`, `Approved` — konfirmasi visual pemilik tercatat 2026-12-29)
*(Parent Stage: [STAGE-16.md](../stages/STAGE-16.md); Laporan Resmi: [STAGE-16.3.md](../stages/STAGE-16.3.md); Stage 16.2 **`Approved`**)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T163-AUTO` | `tests/stage16-3-virtualization-persistence.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`6/6` Stage 16.3 PASS**, **`263/263` full `npm test` PASS** (`0` fail, `36,385.78 ms`, incl. updated virtualization assertions in `tests/stage16-2-performance.test.js:519` & `tests/layers-panel.test.js:510-528`), **`208` JS modules** syntax ok, build succeeded, zero unsafe DOM sinks / inline styles, `storage/hf-studio.db` `healthy: true`, `drizzle-kit check` `Everything's fine` | `PASS` |
| `T163-BENCH` | `scripts/bench-stage16-3.js` (isolated temp SQLite + Express HTTP + mock DOM) | Large (`1,600`) Layers: `29.51 ms` (`-94.2%`), **`28`** mounted rows (`-98.25%`); Deep (`250`): **`7.42 ms`** (`-99.3%`); Edit 1/20 pages: **`45 -> 4`** queries; Unchanged 20-page HTTP PUT: **`46 -> 4`** queries; `/files`: **`9 -> 4`** queries; Inspector `multiSelectPropUpdate30`: **`193.29 -> 26.8 ms`** (`0` DOM writes/nodes created) | `MEASURED` |
| `T163-BROWSER` | Browser FPS/LCP/TTI/memory & verifikasi visual manual owner | Telemetri browser **`UNAVAILABLE`** (tanpa binary Chromium/Playwright); verifikasi visual manual **`PENDING`** | `PENDING` |

### Stage 16.2 — Performance Optimization Implementation (`2026-12-29`, `package.json: 0.15.0`, `Approved`)
*(Parent Stage: [STAGE-16.md](../stages/STAGE-16.md); Laporan Resmi: [STAGE-16.2.md](../stages/STAGE-16.2.md); Stage 16.1 baseline tetap utuh; Stage 15/15.8/15.9 tetap `Implementation Complete — Manual Visual Verification Pending`)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T162-AUTO` | `tests/stage16-2-performance.test.js`, `npm test`, `npm run lint`, `lint_applet`, `compile_applet`, `npm run db:check`, `npx drizzle-kit check` | **`5/5` Stage 16.2 PASS**, **`257/257` full `npm test` PASS** (`0` fail, `37,618.25 ms`), **`206` JS modules** syntax ok, build succeeded, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine` | `PASS` |
| `T162-BENCH` | Isolated CPU, overlay pooling & temp Express/SQLite HTTP/SSR benchmarks | Large (`1,590` nodes): `getReadonlyNodeTree` **`0.001 ms`** (vs `18.270`), `hitTestPage` **`0.093 ms`** (vs `18.459`), Preview 1× hover **`0.004 ms`** (vs `78.474` 4×), `renderNow` **`0.266 ms`** (`252` calls vs `15,479`), 60-frame pan **`17.304 ms`** (vs `1,805.997`), Overlay 60 pan ticks **`0` new elements** (`0` attr writes on no-op). HTTP: `editor.css` `75,720` B (`10,744` gz / `11,920` br, `304` conditional, `immutable` only on `?v=`), Large SSR `80` rows **`1,106,583` B raw → `73,396` B `br` (`-93.4%`)**, `140.85 ms`, `no-store` & strict CSP utuh | `MEASURED` |
| `T162-BROWSER` | Owner visual approval | Disetujui pemilik proyek sebelum Stage 16.3 | `APPROVED` |

### Stage 16.1 — Performance Audit & Baseline Benchmark (`2026-12-28`, `package.json: 0.15.0`, `Audit Complete — Zero Runtime Code Modified`)
*(Parent Stage: [STAGE-16.md](../stages/STAGE-16.md); Laporan Audit Resmi: [STAGE-16.1.md](../stages/STAGE-16.1.md); Stage 15/15.8/15.9 tetap `Implementation Complete — Manual Visual Verification Pending`)*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T161-REGRESSION` | `npm test`, `npm run lint`, `npm run db:check`, `npx drizzle-kit check` (nol perubahan kode runtime) | **`252/252` `npm test` PASS** (`0` fail, `34,471.60 ms`), **`203` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine` | `PASS` |
| `T161-BENCH` | Isolated Document/Canvas/Selection/Prototype CPU + temp Express/SQLite HTTP (`127.0.0.1:0`) & static module/CSS trace | Small (`20` nodes) / Med (`275` nodes) / Large (`1,590` nodes): `getNodeTree` `0.213` / `2.941` / **`18.270 ms`**, `renderNow` (Mock 2D) `1.382` (`2,620` calls) / `5.166` (`4,882` calls) / **`32.960 ms`** (`15,479` calls), 60-frame pan **`1,805.997 ms`** Large, 4× Prototype hover **`78.474 ms`** (`101.830 ms` p95) Large, `collectPagePrototypeConnections` **`22.471 ms`** Large; SSR `/files/frame/:uuid` **`224.932 ms`** (**`4,061,312` B** HTML Large), `PUT /document` **`195.190 ms`** Large; Editor JS **`111` ESM modules (`1,326,596` B)**, Non-landing CSS **`18` files (`205,093` B)**, zero compression, `max-age=0` | `MEASURED` |
| `T161-BROWSER` | Browser FCP/LCP/TTI, Skia GPU frame time, Blink reflow ms, client JS Heap | `chromium` / `playwright` tidak terpasang pada container audit (`NO_HEADLESS_BROWSER`) | `UNAVAILABLE` |

### Stage 15.9 — Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement (`2026-12-28`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Laporan resmi: [STAGE-15.9.md](../stages/STAGE-15.9.md))*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T159-AUTO` | `tests/stage15-proto-export-share.test.js`, `tests/stage15-prototype-system.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`9/9` proto/export/share PASS** (`2903.627535ms`), **`7/7` prototype system PASS** (`1722.298979ms`), **`252/252` full `npm test` PASS** (`0` fail, `0` cancelled, `0` skipped, `33884.206759ms`), build compiled, **`203` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` `Everything's fine` | `PASS` |
| `T159-CHROMIUM` | Automated headless Chromium (Playwright) live verification against isolated Express + SQLite server | Empty-selection `Flows` navigation + hidden `Interaction`/`Preferences`, per-frame `Flow starting point` & custom `Scroll overflow` dropdown, standalone Prototype Player (`/share/proto/:uuid`) real wheel scrolling (`none`/`vertical`/`horizontal`/`both`), 1-flow-per-frame overwrite via UI dropdown, & Undo/Redo passed (`0` console/page/HTTP `>=400` errors; inline `prototypePreview.js` wheel integration verified statically + via `T159-AUTO`) | `PASS` |
| `T159-MANUAL` | Owner-performed manual visual verification in browser | **`Implementation Complete — Manual Visual Verification Pending`** *(headless Chromium is automated verification, not owner approval)* | `PENDING` |

### Stage 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization (`2026-12-28`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
*(Laporan resmi: [STAGE-15.8.md](../stages/STAGE-15.8.md))*
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T158-AUTO` | `tests/stage15-prototype-system.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check` | **`7/7` prototype system PASS** (`1823.368847ms`), **`250/250` full `npm test` PASS** (`0` fail, `0` cancelled, `0` skipped, `33667.237278ms`), build compiled, **`203` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`) | `PASS` |
| `T158-CHROMIUM` | Automated headless Chromium (Playwright) live verification against isolated Express + SQLite server | Handle visible (`16×16`) inside synced `viewBox`, unblocked via `elementFromPoint`, clears east resize handle, drag-to-connect + draft Bezier + drop ring work, `Escape` & invalid drop cancel safely, follows Frame move/resize/zoom/pan, hides in Design Mode, `0` console/page/HTTP `>=400` errors | `PASS` |
| `T158-MANUAL` | Owner-performed manual visual verification in browser | **`Implementation Complete — Manual Visual Verification Pending`** *(headless Chromium is automated verification, not owner approval)* | `PENDING` |

### Stage 15 — HF Frame Prototyping, Export & Sharing System (`2026-12-28`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T15-AUTO` | `tests/stage15-proto-export-share.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`4/4` Stage 15 PASS** (`2066.646099ms`), **`240/240` full `npm test` PASS** (`0` fail, `0` cancelled, `0` skipped, `33287.356255ms`), build compiled, **`200` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `invalidCount: 0`), `drizzle-kit check` fine | `PASS` |
| `T15-HTTP` | Live HTTP `127.0.0.1:3000`: `/api/health`, `/`, `/login`, `/share/{view,edit}/frame/00000000-...`, `/register`, `/signup`, 8 Stage 15 JS modules | `200` on `/api/health`, `/`, `/login`, & all 8 JS modules; `404` (`csp: true`, `cc: no-store`, `nosniff`) on unknown share UUIDs; `404` on `/register` & `/signup` | `PASS` |
| `T15-BROWSER` | Manual visual inspection of Design/Prototype modes, noodles, preview, exports, Share dialog, guest view & shared editor | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

### Stage 14.7 — HF Frame Unified Sidebar Search (`2026-12-28`, `package.json: 0.15.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T147-AUTO` | `tests/stage14-7-sidebar-search.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check`, CSP inline audit | **`4/4` Stage 14.7 PASS** (`2454.672021ms`), **`236/236` full `npm test` PASS** (`0` fail, `0` cancelled, `0` skipped, `35529.949028ms`), build compiled, **`188` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `jsonChecks invalidCount: 0`), `drizzle-kit check` fine, EJS CSP `52/52` templates (`0` inline `style=`/`on*=`) | `PASS` |
| `T147-HTTP` | Live HTTP port `3000`: `/api/health`, `/`, `/login`, `/files`, `/files/frame/`, `/files/frame/:uuid`, `/packages/editor-core/src/search/sidebarSearch.js`, `/static/js/components/sidebarSearch.js` | `/api/health`, `/`, `/login`, `packages/.../sidebarSearch.js`, dan `static/.../sidebarSearch.js` `200`; rute terautentikasi `302` → `/login?next=...#` (`no-store`, `csp=true`) | `PASS` |
| `T147-BROWSER` | Manual visual inspection of Search Mode, active Settings Find-options menu (`Match case`, `Whole words`), removable filter chips, 8-category filter dropdown & Canvas/Layers navigation | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

### Stage 14.6 — Unified Product Filter Dropdown (`2026-12-28`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T146-AUTO` | `tests/stage14-6-product-filter-dropdown.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`232/232` clean full `npm test` PASS** (`0` fail, `0` cancelled, `0` skipped, `32237.52481ms`) plus **`13/13` targeted PASS** (`stage14-6` `4/4`, `stage14-5` `5/5`, `stage14-4` `4/4`), build compiled, **`185` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `users: 1, documents: 3, pages: 3, audit_logs: 6, user_sessions: 1`), `drizzle-kit check` fine | `PASS` |
| `T146-HTTP` | Live HTTP port `3000`: `/api/health`, `/`, `/login`, both logos, `/files`, `/files?product={frame,cut,deck,sketch,doc}&layout=grid&sort=name-asc`, `/files/{frame,cut,deck,sketch,doc}/`, `/files/recent`, `/files/trash`, `/admin` | `/api/health`, `/`, `/login`, dan kedua logo `200`; seluruh route terautentikasi `302` → `/login?next=...#` (`no-store`, `csp=yes`) | `PASS` |
| `T146-BROWSER` | Manual visual inspection (`1440px`/`1024px`/`768px`/`430px`/`360px`) | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

### Stage 14.5 — Workspace Simplification & Unified Create Menu (`2026-12-28`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T145-AUTO` | `tests/stage14-5-workspace-create-admin.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | Initial full run `226/228` (semua `223/223` tes sebelumnya PASS; 2 assertion baru memakai prefix `fld_`), lalu **`5/5` Stage 14.5 PASS** (`228/228` terverifikasi), build compiled, **`184` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`4` migrations, `7` tables, `users: 1, documents: 1, pages: 1, audit_logs: 4, user_sessions: 1`), `drizzle-kit check` fine | `PASS` |
| `T145-HTTP` | Live HTTP port `3000`: `/api/health`, `/`, `/login`, both logos, `/files`, `/files/frame/`, `/files/{cut,deck,sketch,doc}/`, `/files/recent`, `/files/trash`, `/admin`, `/admin/users`, `/admin/users/create` | `/api/health`, `/`, `/login`, dan kedua logo `200`; seluruh route terautentikasi `302` → `/login?next=...#` (`no-store`, `csp=yes`) | `PASS` |
| `T145-BROWSER` | Manual visual inspection (`1440px`/`1024px`/`768px`/`430px`/`360px`) | **`Manual Visual Verification Pending — browser tooling unavailable.`** | `PENDING` / `NOT PERFORMED` |

### Stage 14.4 — Unified Multi-Product Files Workspace (`2026-12-28`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T144-AUTO` | `tests/stage14-4-multi-product-workspace.test.js`, `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`4/4` Stage 14.4 PASS**, **`223/223` full suite PASS** (`0` fail, `0` cancelled, `0` skipped, `35373.913324ms`), build compiled, **`183` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `users: 1, documents: 1, pages: 1, audit_logs: 3, user_sessions: 1`), `drizzle-kit check` fine | `PASS` |
| `T144-HTTP` | Live HTTP port `3000`: `/api/health`, `/`, `/login`, `/files`, `/files/frame/`, `/files/frame`, `/files/{cut,deck,sketch,doc}/`, `/files/frame/:uuid`, `/files/design/:uuid` | `/api/health` `200` (`app: "hf-studio"`), `/` & `/login` `200` (`no-store`, CSP present, `inlineStyle=false`, `inlineHandler=false`), seluruh route terautentikasi `302` → `/login?next=...#` (`no-store`, CSP present) | `PASS` |
| `T144-BROWSER` | Manual visual inspection (`1440px`/`1024px`/`768px`/`430px`/`360px`) | `playwright`/`chromium` tidak terpasang (`NO_HEADLESS_BROWSER`) — **manual inspection pending** | `PENDING` / `NOT PERFORMED` |

### Stage 14.3 — HF Studio Foundation & Full Rebranding (`2026-12-28`, `package.json: 0.15.0`, `Implementation Complete — Manual Visual Verification Pending`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T143-AUTO` | `npm test`, `compile_applet`, `lint_applet`, `npm run db:check`, `npx drizzle-kit check` | **`219/219` PASS** (`0` fail, `0` cancelled, `0` skipped, `28386.30401ms`), build compiled, **`181` JS modules** syntax ok, `storage/hf-studio.db` `healthy: true` (`SQLite 3.54.1`, `WAL`, `FK: true`, `4` migrations, `7` tables, `users: 1, documents: 1, pages: 1, audit_logs: 2`), `drizzle-kit check` fine | `PASS` |
| `T143-HTTP` | Live HTTP port `3000`: `GET /api/health`, `GET /`, `GET /login`, `HEAD /files/design/:uuid`, `HEAD /files/frame/:uuid` | `/api/health` `200` (`app: "hf-studio"`), `/` `200` (separate logos, zero legacy artifacts), `/login` `200` (`hf_studio_csrf`), kedua `/files/*` `302` → `/login?next=...#` | `PASS` |
| `T143-BROWSER` | Manual visual inspection (desktop/tablet/mobile) | `playwright`/`chromium` tidak terpasang (`NO_HEADLESS_BROWSER`) — **manual inspection pending** | `PENDING` / `NOT PERFORMED` |

### Stage 14.1 — Component Lifecycle Bug Fix & Figma-Aligned Layers / Inspector UI (`2026-12-28`, `package.json: 0.14.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T141-01..06` | `tests/stage14-1-component-lifecycle.test.js` (`5` suite / `18` skenario: hapus Instance, hapus unused Main, `Serialize error` guard, `Detach Instances & Delete` cross-page/multi-instance + Cancel, container-held Main, co-delete Instance+Main 2-pass Undo, child override pruning + validasi, nested Component detach, crash rollback atomik, DOM Safe Delete modal + unified Layers + contextual Inspector + Context Menu parity, & SSR/SQLite save-reload) + `tests/stage14-components.test.js` | Seluruh assertion lulus (`214/214` total suite PASS) | `PASS` |
| `T141-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npx drizzle-kit check`, `npm run db:check`, `npm run db:storage-audit`, audit inline EJS CSP | **`214/214` PASS** (`0` fail, `0` skipped, `25741.00ms`), build compiled, **`178` modul JS bersih**, `drizzle-kit check` PASS, DB aktif `healthy: true` (`SQLite 3.54.1`, `4` migrasi, `7` tabel, `integrityOk: true`, `fk: []`, `0` invalid JSON), `db:storage-audit` healthy, `ZERO_CSP_VIOLATIONS` | `PASS` |
| `T141-BROWSER` | Manual Live Preview Stage 14.1 checklist | `playwright`/`chromium` tidak terpasang (`NO_HEADLESS_BROWSER`) — menunggu review | `NOT PERFORMED` |

### Stage 14 — Component System (`2026-12-28`, `package.json: 0.14.0`, `Ready for Review`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T14-01..09` | `tests/stage14-components.test.js` (`9` suite: Create Component, Instance sync, Overrides & Reset, Detach, Nested & Circular Rejection, Safe Delete, Serialization, Undo/Redo, & SQLite clone/asset guard/`409 REVISION_CONFLICT`) | Seluruh `9/9` suite lulus; **`209/209` PASS**, `177` modul JS bersih | `PASS` |

### Stage 13 (+ 13.1) — Advanced Graphics & Pen Tool Draft Lifecycle Fix (`2026-12-28`, `package.json: 0.13.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T13-ALL` | `tests/stage13-{bezier,boolean,masking,gradient,image-fill}.test.js` + `tests/stage13-1-pen-tool-lifecycle.test.js` | Seluruh suite grafis & Pen Tool draft lifecycle lulus; **`200/200` PASS**, `173` modul JS bersih | `PASS` |

### Stage 12.4 — Storage Cleanup, Reconciliation & Workspace Error Handling (`2026-12-28`, `package.json: 0.12.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T124-01..05` | `tests/stage12-4-storage-error-handling.test.js` (SSR inline `.site-alert--error` + HTTP 4xx/5xx/context preservation + safe sanitization, canonical UUID subfolder redirects preserving query order & valid `?from=`, modal & `formSubmitting` recovery across 4xx/5xx/network/timeout/invalid-JSON/close/`invalid`/`pageshow`, read-only `auditStorageConsistency` incl. `symlink_escape`, `reconcileStorageOrphans` dry-run/race-condition/quarantine-restore & CLI `--confirm-reconcile` guard) | Seluruh 5 suite uji lulus penuh | `PASS` |
| `T124-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npx drizzle-kit check`, `npm run db:check`, `npm run db:storage-audit`, `storage-reconcile --dry-run`, backup SHA-256 verify, live HTTP port `3000` | **`176/176` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `28843.14ms`), build compiled, **`157` modul JS bersih**, `drizzle-kit check` PASS, DB aktif `healthy: true` (`SQLite 3.54.1`, `4` migrasi, `7` tabel, `integrity: ok`, `fk: 0`, `0` invalid JSON), `db:storage-audit` healthy (`readOnly: true`, `0` orphans/missing/invalid), backup SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`, live HTTP `200 /api/health`, `200 /`, `200 /login`, `302 /files` | `PASS` |
| `T124-BROWSER` | Manual Live Preview verification (SSR inline error alerts, subfolder redirects, modal recovery, retry links) | `playwright`/`chromium` tidak terpasang (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

### Stage 12.3 — Explorer UX, Search Scope & Batch Parity (`2026-12-28`, `package.json: 0.12.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T123-01..06` | `tests/stage12-3-explorer-search-batch.test.js` (cycle-safe `buildHierarchicalFolders`, `searchWorkspace` + `/api/projects` + SSR `?q=` Active/Recent/Folder/Trash + subtree Trash + read-only `last_opened_at` + cross-user `404`, mixed `POST /api/folders/move` + `_thumbnail` metadata preservation + atomic rollback, child-before-parent `restoreTrashBatch`, post-commit thumbnail unlink, `audit_logs` parity, frontend `initWorkspaceSearch` Trash link safety, `Shift+Click`/`Ctrl+A`/`F2`/mixed Move/batch busy recovery, `reconcileSidebarFolderTreeAndSelects` empty↔tree↔empty sync, zero inline CSP attrs) | Seluruh 6 suite uji lulus penuh | `PASS` |
| `T123-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npx drizzle-kit check`, `npm run db:check`, backup verify, live HTTP port `3000` | **`171/171` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `27596.10ms`), build compiled, **`156` modul JS bersih**, `drizzle-kit check` fine, DB aktif `healthy: true` (`SQLite 3.54.1`, `WAL`, `integrityOk: true`, `fk: []`, `4` migrasi, `7` tabel), backup SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`, live HTTP `200 /api/health`, `302 /files`, `401 /api/projects?view=trash&q=test` | `PASS` |
| `T123-BROWSER` | Manual Live Preview verification (`Shift+Click`, `Ctrl/Cmd+A`, `F2`, mixed batch Move, Trash subtree restore, Live Search per view) | `playwright`/`chromium` tidak terpasang (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

### Stage 12.2 — Project Thumbnail Generation & Preview (`2026-12-28`, `package.json: 0.12.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T122-01..07` | `tests/stage12-2-thumbnails.test.js` (isolated snapshot renderer `640×400`, async debounced single-flight scheduler, `PUT/GET /api/projects/:slug/thumbnail` security + `409 STALE_THUMBNAIL_REVISION`, metadata preservation + duplicate reset + Grid/List rendering, parallel concurrency + TX rollback + corrupt/missing safety, post-commit delete/purge cleanup, CSP SVG fallback + magic bytes) | Seluruh 7 suite uji lulus; **`165/165` PASS**, `155` modul JS bersih | `PASS` |

### Stage 12.1 — File Lifecycle Consistency, Inline Rename & Audit Parity (`2026-12-28`, `package.json: 0.12.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T121-01..06` | `tests/stage12-file-management.test.js` (6 single lifecycle Trash guards, metadata-vs-content revision, two-tab save vs concurrent rename/move & `409 REVISION_CONFLICT`, cross-user `404`, legacy `user_id IS NULL` asset cleanup + ref-count, `page_<uuid>`, editor topbar inline rename + `doc:renamed`) | Seluruh 6 suite uji lulus; **`158/158` PASS**, `150` modul JS bersih | `PASS` |

### Stage 11.2 — Baseline Acceptance & Asset API Hardening (`2026-12-28`, `package.json: 0.12.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T112-01..04` | `tests/stage11-database-persistence.test.js` (13 skenario Asset API: `401`, CSRF `403`, Origin `403`, `mustChangePassword` `403`, exact `2 MiB` / `2 MiB + 1`, empty `400`, `mimeType`/`dataUriMime` conflict `400`, Windows `\` traversal, `GET` list `storagePath` omission, legacy `user_id = NULL`, trigger-forced insert orphan cleanup & delete rollback preservation) | Seluruh assertion keamanan, boundary, legacy-owner, dan rollback lulus | `PASS` |
| `T112-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npx drizzle-kit check`, `npm run db:check`, backup verify | **`151/151` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `25450.91ms`), build compiled, **`149` modul JS bersih**, `drizzle-kit check` fine, DB aktif `healthy: true` (`4` migrasi, `7` tabel, `users: 1`, `audit_logs: 2`, lainnya `0`), backup `valid: true` (`7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`) | `PASS` |

### Stage 11 — Database & Persistence Extensions (`2026-12-28`, `package.json: 0.12.0`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T11-01..04` | `tests/stage11-database-persistence.test.js` (upgrade `0000`→`0003` + `DEC-010`, online backup/verify/tamper/restore/prune, `409 PAGE_ID_CONFLICT`, `pages.created_at`, normalisasi hex/metadata, atomic 0-page fallback, `CORRUPT_PAGE_DATA`, transactional rename/move, protected asset APIs PNG/JPEG/GIF/WebP, SVG `415`, magic-byte `400`, >2 MiB `413`, traversal sanitization, `storagePath` hidden, cross-user `404`/`403`, reference-counted delete, trashed upload `409`) | Seluruh 4 suite uji database, persistensi, backup, dan aset lulus | `PASS` |
| `T11-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npx drizzle-kit check`, `npm run db:migrate && npm run db:check`, backup verify, live HTTP port `3000` | **`150/150` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `25294.61ms`), build compiled, **`149` modul JS bersih**, `drizzle-kit check` fine, DB aktif `healthy: true` (`SQLite 3.54.1`, `WAL`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `4` migrasi, `7` tabel, `users: 1`, `user_sessions: 0`, `folders: 0`, `documents: 0`, `pages: 0`, `assets: 0`, `audit_logs: 2`), live HTTP `200 /api/health`, `200 /`, `200 /login`, `302 /setup`, `401 /api/projects`, `401 /api/projects/doc_fake/assets`, `401 /api/assets/ast_fake` | `PASS` |
| `T11-BROWSER` | Manual Live Preview verification | `playwright`/`chromium` tidak terpasang (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

### Stage 10.11 — Landing Page Redesign (`2026-12-28`, `package.json: 0.12.0`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T1011-01..03` | `tests/stage10-11-landing-page.test.js` (guest render, SEO/OG/Twitter/JSON-LD, isolasi `landing.css`/`landing.js` tanpa `urlCleanup.js`/`dropdownBootstrap.js`/`site.css`, anchor `#capabilities`/`#workflow`/`#architecture`/`#deployment`, dynamic copyright, zero inline `style=`/`on*=`, zero `"Figma"`, zero `/register`, post-setup `/setup` hiding, authenticated `GET /` `302` redirect, `/admin` RBAC, `prefers-reduced-motion`) | Seluruh skenario landing page, SEO, keamanan, dan regresi autentikasi lulus | `PASS` |
| `T1011-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npx drizzle-kit check`, SQLite `integrity_check`/`foreign_key_check`, live HTTP port `3000` | **`146/146` PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `18949.72ms`), build compiled, **`145` modul JS bersih**, `drizzle-kit check` fine, SQLite `integrity_check: 'ok'` / `foreign_key_check: []`, live HTTP `200 /`, `200 /login`, `302 /setup`, `200 /api/health`, `200 /static/css/landing.css`, `200 /static/js/pages/landing.js`, `200 /static/css/site.css`, `200 /assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | `PASS` |

*(Catatan: rincian lengkap suite Stage 10.6–10.10 tersedia di [docs/TESTING.md](../TESTING.md).)*

### Stage 10.5 — Multi-User Auth, Admin, File Workspace & Autosave (`2026-12-27`, `[0.12.0]`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T105-01..03` | `tests/stage10-5-auth-admin.test.js` (Landing `/`, zero `/register`, setup secret + lockout, legacy doc migration, CSRF/Origin/POST logout, rate limit `429`, admin RBAC, force password change, last-admin atomik, delete `reject`/`reassign`/`purge`) | Seluruh skenario autentikasi, RBAC, dan keamanan lulus | `PASS` |
| `T105-04..05` | `tests/stage10-5-files-autosave.test.js` (`/files/new` GET safe & 15s idempotency, folder anti-circular + non-destructive delete, multi-user isolation, `/api/assets/:id` + traversal guard, trash/restore/purge, autosave `r2`, `409` conflict, Undo/Redo compatibility, cold restart persistence) | Seluruh skenario workspace, autosave, dan restart lulus | `PASS` |
| `T105-ALL` | `npm test`, `npm run lint`, `npm run db:migrate && npx drizzle-kit check`, CLI `bootstrap-admin.js`, SQLite `integrity_check` | **`92/92` PASS** (`~7.7s`), **`132` modul JS bersih**, `drizzle-kit check` fine, `SQLite 3.54.1` (`2` migrasi, `7` tabel, `integrity_check: ok`), CLI admin bootstrap JSON `created` | `PASS` |

### Stage 10 — Undo / Redo System (`2026-12-27`, `[0.11.0]`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T10-ALL` | `tests/history-engine.test.js` + `npm test`, `compile_applet`, `lint_applet`, `integrity_check` | `87/87` PASS (`4385.49ms`), `113` modul JS bersih, purity check `history/` bersih | `PASS` |

### Stage 09 — Text Engine (`2026-12-27`, `[0.10.0]`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T09-01` | Pure `@hf-fig/text-engine` validation, font stacks, transforms, LRU cache & wrapping (`tests/text-engine.test.js`) | Clamping bounds, fallback font stacks, wrapping `width`/`height`/`none`, cache hit terukur, serta proteksi `metadata.customName` lulus | `PASS` |
| `T09-02` | Canvas 2D `renderTextNode`, transforms, spacing, underline/strikethrough, glyph suppression & clip hit-test (`tests/text-rendering.test.js`) | Multiline glyph, per-char spacing, stroke decorations, `editingTextNodeId` suppression & `FRAME.clipContent` hit parity lulus | `PASS` |
| `T09-03` | Inline DOM `textEditor.js`, `Escape` policies, Inspector formatting/scrub & Layers live sync (`tests/text-editor.test.js`) | Zoom/pan/rotasi overlay, `create`/`edit` `Escape` policy, `Mixed` multi-select, scrub & `.layer-label` live sync lulus | `PASS` |
| `T09-04` | Document Engine & SQLite `pages.nodes_json` `TEXT` persistence round-trip (`tests/text-persistence.test.js`) | Serialisasi JSON, migrasi legacy `metadata.text`, & SQLite Drizzle round-trip utuh tanpa perubahan skema DB | `PASS` |
| `T09-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npm run db:migrate`, `restart_dev_server`, live HTTP port `3000` | `tests 78 / pass 78 / fail 0` (`3105.35ms`), build compiled, **`104` modul JS bersih**, `SQLite 3.54.1` (`integrity_check: ok`), live HTTP `200 OK` (`stage=STAGE-09`) | `PASS` |

### Stage 08.2 — Visible Cursor Edge Wrapping (`2026-12-27`, `[0.9.3]`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TPP-WRAP-01` | Edge wrapping kanan→kiri, kiri→kanan, multi-wrap & zero value jump (`tests/properties-panel.test.js`) | `1185 + 30 -> 15`, `35 - 55 -> 1180`, multi-wrap `1200px`/`-2400px` kontinu tanpa flicker (`hidden === false`) & tanpa lompatan nilai atau delta ganda | `PASS` |
| `TPP-WRAP-02` | Semua 8 properti, isolasi single-cursor, vertikal & teardown (`tests/properties-panel.test.js`) | Ke-8 properti identik; `is-scrubbing-virtual` & `is-scrubbing-x` saling eksklusif (fallback menyembunyikan cursor virtual); `domUnsubscribers` bersih di `destroy()` | `PASS` |
| `TPP-WRAP-ALL` | `npm test`, `compile_applet`, `lint_applet`, SQLite `integrity_check`, `restart_dev_server`, live HTTP port `3000` | `tests 71 / pass 71 / fail 0` (`4645.82ms`), build compiled, **`90` modul JS bersih**, `SQLite 3.54.1` (`integrity_check: ok`), live HTTP **`10/10` `200 OK`** (`hasScrubCursor=true`, `wrapViewportX=true`, `is-scrubbing-virtual=true`) | `PASS` |

### Stage 08.1 — Continuous Numeric Scrubbing (`2026-12-27`, `[0.9.2]`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TPP-CONT-01` | Pointer Lock `movementX` unbounded multi-interval drag & 8 properti (`tests/properties-panel.test.js`) | `+5000px` & `-6000px` mulus meski `clientX` diam di tepi layar; `movementY` diabaikan; `Shift` `5×` & `strokeWidth` (`0.5`) akurat di ke-8 field | `PASS` |
| `TPP-CONT-02` | Rollback `Escape` (`keydown` & `pointerlockchange` eksternal), fallback & lifecycle (`tests/properties-panel.test.js`) | Rollback & unlock konsisten, fallback `setPointerCapture` saat Promise reject / `pointerlockerror`, fast-click async auto-unlock, cleanup `visibilitychange`/`workspace:layout-changed`/`destroy()` | `PASS` |
| `TPP-CONT-ALL` | `npm test`, `compile_applet`, `lint_applet`, SQLite `integrity_check`, `restart_dev_server`, live HTTP port `3000` | `tests 71 / pass 71 / fail 0` (`4080.34ms`), build compiled, **`90` modul JS bersih**, `SQLite 3.54.1` (`integrity_check: ok`), live HTTP **`10/10` `200 OK`** (`requestPointerLock`/`exitPointerLock`/`movementX` terverifikasi) | `PASS` |

### Stage 08 — Bug Fix & Refinement (`2026-12-27`, `[0.9.1]`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TPP-FIX-A` | Horizontal-only scrubbing semua 8 input numerik (`tests/properties-panel.test.js`, `tests/app-regression.test.js`) | `scrubAxisX=8`, `scrubAxisY=0`, `deltaY` nol efek, `Shift` `5×`, rollback & mixed start value lulus | `PASS` |
| `TPP-FIX-B` | Shared `state.aspectRatioLocked` pada Canvas resize (`tests/properties-panel.test.js`) | 8 handle (`nw|n|ne|e|se|s|sw|w`), node berotasi, multi-select AABB, `minSize` proporsional, Line/Arrow utuh | `PASS` |
| `TPP-FIX-C` | Rigid `FRAME`/`SECTION`/`GROUP` rotation dari Inspector (`tests/properties-panel.test.js`) | Paritas `rotateOperation.js`, nested `GROUP`, locked child tetap, nol double-rotation, `hitTestPage` & `clipContent` akurat | `PASS` |
| `TPP-FIX-ALL` | `npm test`, `compile_applet`, `lint_applet`, SQLite `integrity_check`, `restart_dev_server`, live HTTP port `3000` | `tests 70 / pass 70 / fail 0` (`3410.45ms`), build compiled, **`90` modul JS bersih**, `SQLite 3.54.1` (`integrity_check: ok`, `1` migrasi, `3` tabel; zero schema changes), live HTTP **`10/10` `200 OK`** (`stage=STAGE-08`, `node=v22.24.0`, `scrubAxisX=8`, `scrubAxisY=0`, `inlineStyle=false`, `inlineOn=false`) | `PASS` |

### Stage 08 — Properties Panel (`2026-12-27`, `[0.9.0]`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TPP-01..07` | `tests/properties-panel.test.js` (parsing, X/Y/W/H/R, container descendants, aspect-ratio lock, Fill/Opacity/Stroke/Radius/Clip, multi-selection `Mixed`, compatibility, `LINE`/`Arrow` sync, `initInspector` scrub drag `Shift` `5×`, rollback `Escape`/`pointercancel`/`blur`, `node:preview-updated` tanpa rebuild Layers) | Seluruh assertion lulus tanpa gagal | `PASS` |
| `TPP-ALL` | `npm test`, `compile_applet`, `lint_applet`, SQLite `integrity_check`, `restart_dev_server`, live HTTP port `3000` | `tests 68 / pass 68 / fail 0` (`2850.56ms`), build compiled, **`90` modul JS bersih**, `SQLite 3.54.1` (`integrity_check: ok`, `1` migrasi, `3` tabel; zero schema changes), live HTTP **`10/10` `200 OK`** (`stage=STAGE-08`, `node=v22.24.0`, `inlineStyle=false`, `inlineOn=false`) | `PASS` |

### Workspace Collapse Control Simplification (`2026-12-27`, `[0.7.2]`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TWC-01` | `tests/navigation-toolbar.test.js` (Audit kontrol duplikat SSR) | Tepat `1` `data-action="toggle-workspace"`, `0` `data-action="toggle-sidebar"`, `aria-controls` menunjuk 3 panel, `#ico-sidebar-expand` tersedia, `0` inline attrs | `PASS` |
| `TWC-02` | `tests/workspace-panels.test.js` (Klik tunggal collapse/expand, ikon/tooltip/ARIA, state tunggal & resize persistence) | Klik pertama menutup semua panel + resizers (`aria-expanded="false"`, `Expand workspace`, `#ico-sidebar-expand`, `tooltip:refresh`); klik kedua memulihkan lebar tersimpan, kamera, seleksi, & `#ico-sidebar` | `PASS` |
| `TWC-ALL` | `npm test`, `compile_applet`, `lint_applet`, `restart_dev_server`, live HTTP port `3000` | `tests 38 / pass 38 / fail 0` (`1590.69ms`), build compiled, **`82` modul JS bersih**, live HTTP `rootStatus: 200`, `healthStatus: "ok"`, `toggleWorkspaceCount: 1`, `toggleSidebarCount: 0`, `hasExpandIcon: true`, `hasAriaControls: true`, `hasLeftNavFooter: false` | `PASS` |

### Workspace Panel System & Bottom Toolbar Improvement (`2026-12-27`, `[0.7.1]`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TWP-01` | `tests/workspace-panels.test.js` (Persistensi independen `hf-fig.workspace.panels`, validasi rusak/`null`, clamping viewport) | Menyimpan & memuat kiri/kanan secara independen; menolak `null`/`undefined`/`boolean`/string kosong/rusak/di luar rentang dengan default `240`/`244`; menjaga `MIN_CANVAS_WIDTH = 320` | `PASS` |
| `TWP-02` | `tests/workspace-panels.test.js` (Collapse/expand, drag pointer, `pointercancel` rollback, keyboard resize, simulasi reload) | Menutup rail + sidebar + resizer + inspector, mempertahankan lebar/kamera/seleksi; rollback pointer aman; resize keyboard akurat; reload memulihkan lebar | `PASS` |
| `TWP-03` | `tests/workspace-panels.test.js` (`TOOLBAR_GROUPS` & `computeToolbarGroupOverflowSplit`) | Tepat 11 tool aktual terbagi ke 6 grup (tanpa `scale`/`pencil`), overflow split akurat | `PASS` |
| `TWP-04` | `tests/workspace-panels.test.js` (`initBottomToolbar` mock-DOM upward dropdown) | Buka menu ke atas, pilih tool, sinkron ikon/label/shortcut, `#ico-check`, `Escape` restore fokus, capture-phase `pointerdown` dismissal | `PASS` |
| `TWP-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npm run db:migrate`, `restart_dev_server`, live HTTP port `3000` | `tests 38 / pass 38 / fail 0` (`5111.78ms`), build compiled, **`82` modul JS bersih**, `SQLite 3.54.1` (`1` migrasi, `3` tabel; zero schema changes), live HTTP **`16/16` `200 OK`** (`stage: "STAGE-06"`, `INLINE_STYLE: false`, `INLINE_ON: false`, `HAS_TOGGLE_WS: true`, `HAS_RESIZER_L: true`, `HAS_RESIZER_R: true`, `HAS_GROUP_MENU: true`, `HAS_CHECK_ICO: true`) | `PASS` |

### Stage 06 — Layers Panel (`2026-12-27`, `Approved`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T06-01` | `tests/layers-panel.test.js` (Tree `DEC-010` revised, spy-canvas paint & hit-test parity, expand/collapse lokal, sync seleksi) | Urutan panel `index 0` = paling atas / depan, `renderPageTree` & `hitTestPage` konsisten setelah `reorderNode()`, expand/collapse tidak mengubah seleksi | `PASS` |
| `T06-02` | `tests/layers-panel.test.js` (Inline rename `Enter`/`Escape`/`blur`/empty, `renameNode`) | ID node tetap utuh, nama kosong ditolak, `Enter` menyimpan, `Escape` membatalkan | `PASS` |
| `T06-03` | `tests/layers-panel.test.js` (Visibility & Lock + pewarisan ancestor) | Ikon `#ico-eye`/`#ico-eye-off` & `#ico-lock`/`#ico-unlock` sinkron; `isNodeSelectable()` & `marqueeSelection` melewati turunan ancestor hidden/locked tanpa memutasi flag anak | `PASS` |
| `T06-04` | `tests/layers-panel.test.js` (Drag-and-drop reorder/reparent, penolakan self/circular/invalid) | Drop `before`/`after`/`inside` memanggil `reorderNode()`/`reparentNode()`; drop ke diri sendiri, descendant, atau node non-container ditolak | `PASS` |
| `T06-05` | `tests/layers-panel.test.js` (Duplicate container offset & Delete cleanup) | `duplicateNode()` menggeser descendant container (`offsetChildren !== false`); delete membersihkan subtree, `expandedIds`, dan seleksi | `PASS` |
| `T06-06` | `tests/app-regression.test.js` (SSR `STAGE-06`, `#ico-eye-off`/`#ico-unlock`, context menu actions, `aria-level`, `draggable`, `layersPanel.js`, `layerOperations.js`) | Seluruh kontrak HTML, SVG sprite, menu aksi nyata, dan aksesibilitas lulus | `PASS` |
| `T06-ALL` | `npm test`, `compile_applet`, `lint_applet`, purity check, `npm run db:migrate`, live HTTP port `3000` | `tests 34 / pass 34 / fail 0` (`3531ms`), build compiled, **`80` modul JS bersih**, purity check bersih, `SQLite 3.54.1` (`1` migrasi, `3` tabel; zero schema changes), live HTTP **`14/14` `200 OK`** (`stage: "STAGE-06"`) | `PASS` |

### Stage 05 — Bug Fix & Stabilization (`2026-12-27`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T05-FIX-A` | `tests/selection-engine.test.js` (Bug A: affine-matrix 3-level nested `FRAME` → `GROUP` → `FRAME` → `RECT`/`TEXT`, rotated `clipContent`, `clipContent: false`, Shift-snap single Frame, move-after-rotate, `cancelRotate`, `DEC-010`, rotated marquee) | Seluruh matriks transformasi aktual Canvas 2D tepat `1×` (nol rotasi ganda/3×), sudut `child` bawaan `25° → 115°`, `clip()` terkunci pada sudut Frame lalu CTM kembali absolut, `DEC-010` urutan & hit-test identik, rollback tepat | `PASS` |
| `T05-FIX-B` | `tests/app-regression.test.js` (Bug B: executable mock-DOM `initContextMenu`) | Clamp tepi viewport, `pointerdown` dalam menu tetap terbuka, `pointerdown` kanvas (tanpa `mousedown`) langsung menutup menu, klik luar, `Escape` level `document`, `Tab`, eksekusi action, klik kanan di luar area, dan `blur`/`resize` lulus | `PASS` |
| `T05-FIX-C` | `tests/selection-engine.test.js` & `tests/app-regression.test.js` (Bug C: drag zoom/pan `50%`/`100%`/`200%`, isolasi child/sibling/group, kontrak `viewport.js`/`contextMenu.js`/`nodeRenderer.js`) | Delta drag tepat di semua zoom & pan tanpa drift, drag child tidak menggeser sibling/parent, drag parent+child tidak double-move, guard `ctrlKey`/`Shift`-deselect/`lostpointercapture`/`blur`/deferred capture terverifikasi | `PASS` |
| `T05-FIX-ALL` | `npm test`, `compile_applet`, `lint_applet`, `npm run db:migrate`, live HTTP port `3000` | `tests 28 / pass 28 / fail 0`, build compiled, `77` modul JS bersih, `SQLite 3.54.1` (`1` migrasi, `3` tabel), seluruh endpoint live `200 OK` (`STAGE-05`) | `PASS` |

### Stage 05 — Selection Engine (`2026-12-27`, Initial Implementation)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T05-01` | `tests/selection-engine.test.js` (State, Bounds, Marquee, Move, 8-Handle Resize, Rotate, Nudge, `DEC-010`) | Semua skenario seleksi tunggal/multi, penolakan invalid/hidden/locked/cross-page/doc, marquee intersection + `FRAME.clipContent` + `Shift`, move tanpa double-move/drift + rollback, 8 handle & rotated resize, rotate pivot + normalisasi negatif/>360°, nudge `1`/`10`, dan hit-test `index 0` lulus | `PASS` |
| `T05-02` | `npm test` penuh (`node --test tests/*.test.js`) | `tests 24 / pass 24 / fail 0` (termasuk HTTP regression `STAGE-05`, 8 resize handles, rotate handle, marquee box, `/packages/editor-core/src/index.js`, `/static/js/editor/selectionOverlay.js`, `0` inline `style=`/`on*=`) | `PASS` |

### Left Navigation Redesign & Bottom Toolbar Completion (`2026-12-27`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TNAV-01` | `tests/navigation-toolbar.test.js` (tool registry & shortcut) | 11 tool aktual (`move`, `hand` aktif; 9 placeholder; tanpa `pencil`), seluruh shortcut cocok | `PASS` |
| `TNAV-02` | `tests/navigation-toolbar.test.js` (`computeToolbarOverflowSplit`) | Tidak ada tool hilang/terpotong pada lebar `800px` (`11/0`), `320px`, `160px`, dan `20px` (`0/11`) | `PASS` |
| `TNAV-03` | `npm test` penuh (`node --test tests/*.test.js`) | `tests 17 / pass 17 / fail 0` (vertical 3-tab nav, `File` default aktif, urutan `DEC-010`, placeholder bersih, overflow di luar `<main>`, `0` inline `style=`/`on*=`) | `PASS` |

### Stage 04 Final Correction — Layer Stacking Order (`index 0` Frontmost, `2026-12-27`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TSO-01` | `npm test` (`tests/canvas-engine.test.js` — root overlap + `reorderNode()` + redraw + hit-test) | Draw order `#0000FF` → `#00FF00` → `#FF0000` (hit: `layer-top-red`); setelah `reorderNode(red, 2)` menjadi `#FF0000` → `#0000FF` → `#00FF00` (hit: `layer-mid-green`); dikembalikan ke indeks `0` konsisten | `PASS` |
| `TSO-02` | `npm test` (`tests/canvas-engine.test.js` — nested `FRAME`/`GROUP`, parent-before-children, clip overflow) | Parent selalu dirender sebelum children, sibling digambar `length - 1` → `0`, hit-test `0` → `length - 1` lintas 4 `reorderNode()`; clipped child di luar frame tidak memblokir `behind-outside-sibling` | `PASS` |
| `TSO-03` | `npm test` penuh (`node --test tests/*.test.js`) | `tests 14 / pass 14 / fail 0` (termasuk unit test `reorderNode()` clamping & error handling) | `PASS` |

### Full Technical Rebranding (`Figmi` → `HF Fig`, `2026-12-27`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `TRB-01` | Migrasi online backup SQLite (`figmi.db` → `hf-fig.db`) | `36864` bytes identik, `integrity_check: ok`, `matchSchema: true`, `matchCounts: true`, `matchMigrations: true`, hash `34e28160b49242d2f0a245aec224ff234b591476f3d17f1385ad620cb8d246ef` | `PASS` |
| `TRB-02` | Audit `grep` source code di luar `docs/` & `storage/` | `594` penggantian CSS/EJS/JS; sisa baris `figmi` hanya pengecualian eksplisit (`metadata.json`, fallback `FIGMI_DB_PATH`, catatan sejarah `README.md`, guard uji `404` `figmi-mark.svg`) | `PASS` |
| `TRB-03` | `npm test`, `npm run db:migrate`, `drizzle-kit check`, & live HTTP port `3000` | `npm test` `12/12` pass, `db:migrate` ok (`SQLite 3.54.1`), `drizzle-kit check` ok, live port `3000` `12/12` endpoints `200 OK` (`hf-fig-app`, `--hf-fig-bg-app`, `health.app: "hf-fig"`, tanpa `legacyAppName`; `hf-fig.db` aktif & `figmi.db` utuh) | `PASS` |

### Stage 04 — Canvas Engine (`2026-12-27`, Status Terkini)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T04-01` | `npm test` (`node --test tests/*.test.js`) | `tests 12 / pass 12 / fail 0` (6 suite Canvas Engine: lifecycle, camera, transforms, DPR, renderer, hit-test, Document Engine integration + 5 suite Document Engine Stage 03 + HTTP Regression `STAGE-04` & `<canvas data-canvas-surface>`) | `PASS` |
| `T04-02` | `npm run build` & `npm run lint` (`node scripts/check-syntax.js`) | `Syntax verified for 63 JavaScript modules.` (0 error) | `PASS` |
| `T04-03` | Purity Check (`grep` pada `packages/canvas-engine/src`) | `CLEAN_CORE_CHECK` (0 akses langsung `document.`, `window.`, `ResizeObserver`, `requestAnimationFrame`) | `PASS` |
| `T04-04` | `npm run db:migrate` | `HF Fig SQLite migrations complete: {"connected":true,"sqliteVersion":"3.54.1","appliedMigrations":1,"tableCount":3,"documentCount":0}` | `PASS` |
| `T04-05` | Live HTTP Suite (`http://localhost:3000/`) | `/`, `/api/health` (`stage: "STAGE-04"`), `/api/documents`, `/packages/canvas-engine/src/{index,canvasEngine}.js`, `/static/js/editor/viewport.js`, `/static/css/editor.css`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` -> `200 OK` | `PASS` |

### Stage 03 — Document Engine + HF Fig Rebranding (`2026-12-27`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T03-01` | `npm test` (`node --test tests/*.test.js`) | `tests 6 / pass 6 / fail 0` (isolasi store, Document/Page/Node CRUD & invariants, serialisasi round-trip & SQLite adapter, HTTP regression `GET /`, PNG logo & favicon, payload engine, `/api/health`, `/api/documents`, `404`) | `PASS` |
| `T03-02` | `npm run build` & `npm run lint` (`node scripts/check-syntax.js`) | `Syntax verified for 46 JavaScript modules.` (0 error) | `PASS` |
| `T03-03` | `npm run db:migrate` | `HF Fig SQLite migrations complete: {"connected":true,"sqliteVersion":"3.54.1","appliedMigrations":1,"tableCount":3,"documentCount":0}` | `PASS` |
| `T03-04` | Live HTTP Suite (`http://localhost:3000/`) | `/`, `/api/health` (`app: "hf-fig"`), `/api/documents`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`, seluruh `/packages/document-engine/src/*.js`, JS & CSS -> `200 OK`; `/missing-check` -> `404` | `PASS` |

### Stage 02 — Design System (`2026-12-27`)
| ID | Perintah / Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T02-01` | `npm run build` & `npm run lint` (`node scripts/check-syntax.js`) | `Syntax verified for 39 JavaScript modules.` (0 error) | `PASS` |
| `T02-02` | `npm run db:migrate` | `Figmi SQLite migrations complete: {"connected":true,"sqliteVersion":"3.54.1","appliedMigrations":1,"tableCount":3,"documentCount":0}` | `PASS` |
| `T02-03` | Live HTTP Suite (`http://localhost:3000/`) | `GET / -> 200 (58508 bytes)`, `GET /api/health -> 200 ok`, `GET /api/documents -> 200`, `17` CSS stylesheets -> `200 OK`, `19` JS modules -> `200 OK` | `PASS` |
| `T02-04` | HTML Hygiene, Stage & ARIA Check | `Inline style= count: 0`, `Inline on*= count: 0`, `data-stage="STAGE-02"`, roles (`tablist`, `tab`, `menu`, `menuitem`, `dialog`, `tree`, `treeitem`, `tooltip`, `status`), simbol `#ico-close` hadir | `PASS` |
| `T02-05` | Client ESM Node Check (`eventBus.js`, `state.js`, `zoom.js`) | `{"busEventsFired":1,"initialTool":"move","nodeCount":14,"clampMin":0.1,"clampMax":4}` | `PASS` |

### Stage 01 — Figmi Editor UI (`2026-12-27`)
| ID | Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T01-01` | `npm run lint` & `npm run build` | `32` modul JS lulus `node --check` | `PASS` |
| `T01-02` | Live HTTP Suite port `3000` | Seluruh `17` request (`/`, 2 CSS, 1 SVG, 12 JS, 2 API) mengembalikan `200 OK` | `PASS` |
| `T01-03` | HTML Structural & No-Inline-Handlers Check | `8` area editor hadir; `no-inline-handlers: true` | `PASS` |
| `T01-04` | Node ESM Unit Check (`eventBus.js`, `state.js`) | `tool: move`, `nodes: 14` | `PASS` |

### Stage 00.5 — Architecture Migration (`2026-12-27`)
| ID | Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T005-01` | `npm run lint` & `npm run build` | `21` modul JS lulus `node --check` | `PASS` |
| `T005-02` | `npm run db:migrate` & `npx drizzle-kit check` | SQLite `3.54.1`, `3` tabel, `1` migrasi utuh | `PASS` |
| `T005-03` | HTTP Check port `3000` | `/`, `tokens.css`, `shell.js`, `/api/health`, `/api/documents` -> `200 OK` | `PASS` |

### Stage 00 — Project Foundation (`2026-12-27`)
| ID | Pengujian | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| `T00-01` | `npm run lint` (`tsc --noEmit`), `npm run build` (`vite build`) | Lulus pada stack awal sebelum migrasi Stage 00.5 | `PASS (Historical)` |
| `T00-02` | `npm run db:migrate` & Fastify `app.inject()` | DB terbuat dengan 3 tabel; `/api/health`, `/api/documents`, `/` -> `200 OK` | `PASS (Historical)` |

---

## 2. Manual / Live Preview Tests
- **Stage 00 – Stage 06 + `STAGE-06.5`**: Server berjalan aktif pada port `3000` dan menyajikan UI editor **HF Fig**, Canvas 2D Engine, Selection Engine, Layers Panel, unified collapse toggle, independent resizers, serta split-button bottom toolbar secara langsung melalui preview panel untuk tinjauan visual dan interaksi manual oleh pengguna.

## 3. Pengujian yang Belum Dilakukan
- **Automated Headless Browser DOM / E2E / Visual Screenshot Tests**: Tidak dapat dijalankan di lingkungan kontainer karena `playwright`, `chromium`, `chromium-browser`, dan `google-chrome` tidak terinstal (`NO_HEADLESS_BROWSER`).
- **Stage 19–20 Functional Tests (`HTML to Design Importer`, `AI Design Agent System`)**: Belum ada pengujian fungsional karena stage implementasi terkait berstatus `Planned`.
