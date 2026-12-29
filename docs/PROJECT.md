# HF Studio — Project Overview

*(Umbrella platform **HF Studio** featuring **HF Frame**; previously **HF Fig** prior to Stage 14.3 and **Figmi** prior to Stage 03)*

## Overview
**HF Studio** is an independently engineered creative workspace platform whose public homepage lives at `/`. Its first available application is **HF Frame** (formerly **HF Fig**), a web-based vector and interface design editor inspired by Figma's UI3 dark workspace. Planned suite applications (`HF Deck`, `HF Sketch`, `HF Doc`, `HF Cut`) are listed strictly as **`Coming soon`** and are not implemented.

## Brand Hierarchy
- **HF Studio** — Umbrella platform and public-facing brand (`/`, unified `/files` All Projects hub, separate logo `/assets/hf-studio-logo.png`).
- **HF Frame** — Available design editor (`/files/frame/` workspace, `/files/frame/:uuid` canonical editor, separate logo `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`).
- **Future Products (`Coming soon`, not implemented)**: `HF Cut` (`/files/cut/`), `HF Deck` (`/files/deck/`), `HF Sketch` (`/files/sketch/`), `HF Doc` (`/files/doc/`).

## Main Objectives
- Deliver a self-hosted creative workspace under **HF Studio**, led by **HF Frame**'s UI3 dark editor layout, interaction patterns, and workflow responsiveness.
- Render all server-side HTML through **EJS** templates served by **Express.js**.
- Power all frontend interactivity using modular **Vanilla JavaScript ES Modules**, **HTML5**, **CSS3**, **SVG**, and **HTML Canvas** with zero frontend build tools or frameworks.
- Maintain a framework-agnostic normalized **Document Engine** (`packages/document-engine/`) shared directly between Express server routes and native browser ES Modules.
- Persist user accounts, sessions, folders, document metadata, pages, audit logs, and binary asset references in **SQLite (`better-sqlite3`)** via **Drizzle ORM** and local filesystem storage.

## Fixed Technology Stack
- **Runtime**: Node.js `v22.24.0` active (`npm 10.9.9`, `better-sqlite3 13.2.0`); `Node.js v26.15.1 LTS` recorded as **PENDING RUNTIME MIGRATION** (read-only container).
- **Backend**: Express.js 4 (JavaScript ES Modules)
- **View Engine**: EJS 7 (server-side HTML rendering)
- **Frontend**: HTML5, CSS3 (custom CSS variables, no CSS frameworks), Vanilla JavaScript ES Modules, SVG, HTML Canvas
- **Database**: SQLite (`better-sqlite3`) + Drizzle ORM + versioned SQL migrations (`drizzle-kit`, 4 applied migrations `0000`–`0003`)
- **Storage**: SQLite (`/app/applet/storage/hf-studio.db`) + local filesystem (`storage/documents`, `storage/assets`, `storage/thumbnails`, `storage/backups`). For self-hosted deployment, configure `HF_STUDIO_DB_PATH` and `HF_STUDIO_STORAGE_DIR` on persistent volumes decoupled from container lifecycle (legacy `HF_FIG_*` / `FIGMI_DB_PATH` fallbacks supported; see [docs/DATABASE.md](./DATABASE.md)).

## Project Constraints
- Must run on a single port (`3000`) directly via `node server.js`.
- **Prohibited technologies**: React, Vue, Angular, Svelte, Next.js, Nuxt, Astro, Vite, Webpack, Tailwind CSS, Bootstrap, jQuery, or any frontend framework/build tool.
- Must progress incrementally stage-by-stage with user approval between stages.
- Every functional control must perform a real action; visual placeholders must be clearly distinguished from implemented engine features.

## Current Development Status (`package.json: 0.16.0`, 2026-12-29)
- **Approved**: `STAGE 00` through `STAGE 14.1`, [`STAGE 14.3`](./stages/STAGE-14.3.md) through [`STAGE 14.8`](./stages/STAGE-14.8.md), [`STAGE 16.2`](./stages/STAGE-16.2.md)–[`STAGE 16.4`](./stages/STAGE-16.4.md), and [`STAGE 17 — QUALITY ASSURANCE`](./stages/STAGE-17.md).
- **Ready for Review**: `STAGE 14.2 — WORKSPACE UX REFINEMENT` (Version `0.15.0`, 219/219 tests PASS, Page Management, Context-Sensitive Right Inspector, Workspace Navigation Refinement, Collapse Button & Layers Header Refinement).
- **Implementation Partially Complete — Runtime Migration Pending**:
  - [`STAGE 18.6 — IMAGE EDITING & CROP TOOLS + TOP NAVIGATION REFINEMENT + NODE.JS 26 MIGRATION`](./stages/STAGE-18.6.md) ([Handoff](./stages/STAGE-18.6-HANDOFF.md), [Checklist](./stages/STAGE-18-18.5-18.6-VERIFICATION.md); **`0.16.0`**, **`14/14`** Stage 18.6 PASS, **`330/330`** total PASS across **`58`** suites on both `v22.24.0` & isolated SHA-256-verified **`Node.js v26.15.1`**, **`240` JS modules** clean, **`62/62` EJS views `CSP_CLEAN`**, `storage/hf-studio.db` `healthy: true`, fixes `BUG-18-01`/`BUG-18.5-01`/`BUG-18.6-01`/`BUG-18.6-02`; **AI Studio Preview runtime remains `v22.24.0` — runtime migration & owner visual review pending**).
- **Implementation Complete — Manual Visual Verification Pending**:
  - [`STAGE 19 — WEB TO FRAME`](./stages/STAGE-19-WEB-TO-FRAME.md) (**`0.16.0`**, **`7/7`** Stage 19 + Toolbar PASS, **`334/334`** total PASS across **`59`** suites, **`251` JS modules** clean, **`63/63` EJS views `CSP_CLEAN`**, **`0` AI imports**, `db:check` & `storage-audit` `healthy: true`; deterministic URL → native HF Frame reconstruction via SSRF-guarded Chromium `155.0.8059.12` CDP capture without AI; canonical `formatProjectUrl` fix `BUG-19-01` verified; supersedes historical HTML-to-Design draft [`STAGE-18-HTML-TO-DESIGN.md`](./stages/STAGE-18-HTML-TO-DESIGN.md)).
  - [`STAGE 19.1 — WEB TO FRAME RECONSTRUCTION, ASSET EXTRACTION & TYPOGRAPHY REFINEMENT`](./stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md) (**`0.16.0`**, **`6/6`** Stage 19.1 PASS, **`254` JS modules** clean, **`63/63` EJS `CSP_CLEAN`**, **`0` AI imports**, `db:check` & `storage-audit` `healthy: true`; relative URL resolution via `new URL(ref, finalPageUrl)`, native `image/avif`, custom WOFF2 fonts w/ variable weight-range dedup & CSP-safe `FontFace` loader, native flat rich text runs + partial-selection `Mixed` inspector, CSS Grid/Sticky/Fixed/Filter metadata, deduplicated diagnostics; live `games.hfplays.com` verified: `17/17` imgs incl. `4` AVIF, `2/2` WOFF2 fonts, `3` richText, `585` nodes).
  - [`STAGE 19.2 — UNIVERSAL FONT IMPORT, RICH TEXT COLOR EDITING & WEB RECONSTRUCTION FIDELITY`](./stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md) (**`0.16.0`**, **`3/3`** Stage 19.2 PASS, **`342/343`** full suite [1 Turn-1 `engines.node` mismatch], **`256` JS modules** clean, **`0` EJS CSP violations**, **`0` DB migrations/deps**, `db:check` & `storage-audit` `healthy: true`; universal WOFF2/WOFF/TTF/OTF font upload/manager API + handoff ZIP `@font-face`, 7 generic CSS fonts, CSP-safe mirrored rich-text live editor backdrop + Undo stale-runs fix, HSL/HSLA & complex/repeating/multi-layer gradients, Grid/pinning/transition metadata, isolated `IFRAME` placeholders, `backdrop-filter: blur()` fallback, and grouped diagnostics).
  - [`STAGE 19.3 — WEB TO FRAME TYPOGRAPHY FIDELITY & HF FRAME DEMO WORKSPACE`](./stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md) (**`0.16.0`**, **`5/5`** Stage 19.3 PASS w/ real Chromium capture, **`347/348`** full suite [1 Turn-1 `engines.node` mismatch], **`262` JS modules** clean, **`65/65` EJS `CSP_CLEAN`**, **`0` AI imports**, **`0` DB migrations/deps**, `db:check` & `storage-audit` `healthy: true`; exact computed/variable typography preservation, descriptor-level missing font editing lock & unlock recovery, zero-login `/demo/frame` IndexedDB workspace with portable `.hf-frame.json` packages and visitor-scoped `/api/demo/web-to-frame/*`, zero SQLite writes).
  - [`STAGE 18 — DEVELOPER MODE & DESIGN HANDOFF`](./stages/STAGE-18.md) ([Handoff](./stages/STAGE-18-HANDOFF.md); `311/311` tests PASS across `56` suites, `236` JS modules clean, `61/61` EJS views `CSP_CLEAN`, zero DB migrations/deps).
  - [`STAGE 18.5 — DEVELOPER MODE & EDITOR UI REFINEMENT`](./stages/STAGE-18.5.md) ([Handoff](./stages/STAGE-18.5-HANDOFF.md); **`315/315` tests PASS** across **`57`** suites, **`237` JS modules** clean, **`62/62` EJS views `CSP_CLEAN`**, `storage/hf-studio.db` `healthy: true`, zero new npm deps/migrations; manual visual verification **pending**).
  - [`STAGE 15 — HF FRAME PROTOTYPING, EXPORT & SHARING SYSTEM`](./stages/STAGE-15.md) *(incl. `15.8` & `15.9`)* and [`STAGE 16.5`–`16.7`](./stages/STAGE-16.md).
- **Deferred — Future Development**:
  - [`STAGE 20 — AI DESIGN AGENT SYSTEM`](./stages/STAGE-19-AGENT-SYSTEM.md) *(not implemented, not a dependency for Stage 19 or v1.0.0)*.
- **Planned (Direct Stable Target — Beta Release Removed)**:
  - **Stage 21 — Production Hardening & Final Quality Assurance** (`Planned`)
  - **Stage 22 — Stable Release (`HF Studio v1.0.0`)** (`Planned` — Beta Release removed from roadmap)
- **Master Context**: See [docs/FULL/MASTER-PROJECT-CONTEXT.md](./FULL/MASTER-PROJECT-CONTEXT.md)
- **Cumulative Record**: See [docs/FULL/FULL-PROJECT.md](./FULL/FULL-PROJECT.md) and [docs/FULL/README.md](./FULL/README.md)

## Active Database Baseline Decision (Stage 11.2 — Opsi B)
- On `2026-12-28`, the project owner explicitly accepted the current active database **`/app/applet/storage/hf-fig.db`** as the **new baseline** for HF Fig (`DEC-022` — Accepted).
- Development continued in a forked/rematerialized GitHub environment where the `storage/` directory was excluded by `.gitignore`. The historical snapshot recorded in an earlier environment (`2 users`, `2 folders`, `6 documents`, `6 pages`) was **not found** in this workspace and is **not** restored.
- Stage 11.1 proved that the active database was initialized fresh at `2026-12-28T10:44:33.646Z` before Stage 11 started; Stage 11 migration `0003` did **not** cause data loss.
- Verified baseline counts: `1` active admin user, `0` user sessions, `0` folders, `0` documents, `0` pages, `0` assets, `2` audit logs (`bootstrap_admin`, `login_success`), `4` applied migrations (`0000`–`0003`).
- Verified pre-Stage-11 online backup: `storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db` (`176128` bytes, SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`).

## Active Database Post-Migration Snapshot (Stage 14.3 — `storage/hf-studio.db`)
- Migrated safely from `storage/hf-fig.db` to **`/app/applet/storage/hf-studio.db`** via online SQLite backup (`storage/backups/hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db`, SHA-256 `c10994910fed871ed44e080c63f81548f3710dd326af111b5dc8d0610bc270bb`); legacy files archived in `storage/backups/legacy-hf-fig-db/`.
- Verified counts (identical row-content hashes across source, backup, and destination): `1` admin (`hfplays`), `0` sessions, `0` folders, `1` document (`doc_020601ab-e706-408f-bf94-01b6ddd4c708`, `"Untitled"`), `1` page (`"Page 1"`), `0` assets, `2` audit logs, `4` applied migrations (`0000`–`0003`).

## Completed Capabilities (through Stage 14.7 — pending manual visual review)
- Pure Node.js + Express.js + EJS + Vanilla JS ES Modules architecture on port `3000` under **HF Studio** (`/assets/hf-studio-logo.png`) featuring **HF Frame** (`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`).
- Multi-user authentication (`scrypt`, HTTP-only `hf_studio_sid` sessions, CSRF/Origin, CSP, rate limiting), **HF Studio**-branded Admin Console (`/admin*`, `All Projects` shortcut), simplified workspace sidebar (`All Projects`, `Recent`, `Trash`, `Folders`), unified **`+ Create`** dropdown (`HF Frame` available, `HF Cut`/`HF Deck`/`HF Sketch`/`HF Doc` disabled `Coming Soon`, `Folder`, zero fake `Import`), toolbar **`Product Filter`** dropdown (`[Product Filter ▼] [Alphabetical ▼] [Grid] [List]` on `/files` preserving `layout`/`sort`/`q` with selectable `Coming Soon` filtering), unified **All Projects** Files Workspace (`/files`, `/files/frame/`, honest Coming Soon `/files/{cut,deck,sketch,doc}/`, canonical `/files/frame/:uuid` & `/files/folder/:uuid`, legacy `302` redirects for `/files/design/:uuid` & `/files/project/:slug`), and redesigned dark-neutral public landing page (`/`).
- Normalized **Document Engine** (`@hf-fig/document-engine`), pure **Text Engine** (`@hf-fig/text-engine`), **Canvas Engine** (`@hf-fig/canvas-engine`, `DEC-010` index `0` frontmost), **Selection, Search & Editor Core** (`@hf-fig/editor-core`), unified **Pages & Layers Panel** with full-width **HF Frame Unified Sidebar Search** (`sidebarSearch.js`, Find-only 8-category filter dropdown, cross-page non-mutating search, collapsed-ancestor reveal & Canvas viewport navigation), **Properties Panel**, and transactional **Undo/Redo** history.
- Stage 11 SQLite & persistence extensions: additive index migration `0003`, maintenance/backup/verify/restore CLI (`maintenance.js`, `scripts/db-maintenance.js`, `db:check`, `db:backup`), `projectService.js` transaction/validation hardening, and protected raster asset APIs (`GET/POST /api/projects/:slug/assets`, `GET/DELETE /api/assets/:id`) with strict MIME/magic-byte/conflict checks, `2 MiB` cap, Unix & Windows path-traversal guards, legacy `user_id = NULL` owner fallback, rollback orphan cleanup, and reference-counted deletion.

## Known Limitations
- Historical database (`2 users / 2 folders / 6 documents / 6 pages`) from the prior environment is not present and has not been recovered.
- Historical FK `ON DELETE` drift from `0001_overrated_husk.sql` (`NO ACTION` vs schema `RESTRICT`/`SET NULL`) is retained intentionally without destructive table rebuilds (`DEC-021`) and enforced atomically in service transactions.
- `Node.js v26.15.1 LTS` runtime migration is pending (read-only container; active runtime is `v22.24.0`).
- Headless Chromium automated verification is available and passed for Stage 15.8 and Stage 15.9, but owner-performed manual visual approval remains pending before Stage 15 can be marked `Approved`.
