# HF Studio

**HF Studio** is an independent, self-hosted creative workspace platform whose first available application is **HF Frame** (formerly **HF Fig** / **Figmi**), a web-based vector and interface design editor built directly on Node.js, Express, server-rendered EJS templates, native CSS, Vanilla JavaScript ES Modules, SVG, and SQLite with Drizzle ORM.

Planned suite applications (**HF Deck**, **HF Sketch**, **HF Doc**, **HF Cut**) are listed as **Coming soon** and are not implemented yet.

## Technology Stack

- **Runtime**: Node.js `v22.24.0` active in AI Studio Preview (target **`>=26.15.1`** configured in `package.json`, `.nvmrc`, `.node-version`; isolated `v26.15.1` compatibility verified `330/330` PASS, active hosting migration pending)
- **Backend**: Express.js (`apps/server`)
- **Templates & Frontend**: EJS + HTML5 + Native CSS3 + Vanilla JS ES Modules (`apps/web`)
- **Document Engine**: Framework-agnostic normalized document, page, and node-tree engine (`packages/document-engine`)
- **Canvas Engine**: Isolated HTML Canvas 2D engine with unified camera, DPR transforms, adaptive grid, shape rendering, and hit testing (`packages/canvas-engine`)
- **Database & Migrations**: SQLite (`better-sqlite3`, `./storage/hf-studio.db`) + Drizzle ORM (`database/schema`, `database/migrations`)

> Zero frontend frameworks or build tools are used (no React, Vue, Vite, Webpack, Tailwind CSS, or TypeScript).

## Getting Started

```bash
npm run db:migrate
npm run build
npm test
npm start
```

The application serves on `http://localhost:3000`. Configure persistent paths with `HF_STUDIO_DB_PATH` and `HF_STUDIO_STORAGE_DIR` (legacy `HF_FIG_*` fallbacks supported; see `.env.example` and [`docs/DATABASE.md`](docs/DATABASE.md)).

## Project Documentation

- Roadmap: [`docs/ROADMAP.md`](docs/ROADMAP.md) · Cumulative Roadmap: [`docs/FULL/FULL-ROADMAP.md`](docs/FULL/FULL-ROADMAP.md)
- Changelog: [`docs/CHANGELOG.md`](docs/CHANGELOG.md)
- Stage 18.6 Report (`Implementation Partially Complete — Runtime Migration Pending`): [`docs/stages/STAGE-18.6.md`](docs/stages/STAGE-18.6.md)
- Stage 18.5 Report (`Implementation Complete — Manual Visual Verification Pending`): [`docs/stages/STAGE-18.5.md`](docs/stages/STAGE-18.5.md)
- Stage 18 Report (`Implementation Complete — Manual Visual Verification Pending`): [`docs/stages/STAGE-18.md`](docs/stages/STAGE-18.md)
- Stage 17 QA Report (`Approved`): [`docs/stages/STAGE-17.md`](docs/stages/STAGE-17.md)
- Stage 19 — Web to Frame (`Implementation Complete — Manual Visual Verification Pending`): [`docs/stages/STAGE-19-WEB-TO-FRAME.md`](docs/stages/STAGE-19-WEB-TO-FRAME.md) *(zero-AI deterministic Chromium capture & reconstruction; **`334/334` tests PASS**, `59` suites, `251` JS modules, `63/63` EJS views `CSP_CLEAN`; supersedes historical HTML-to-Design draft [`STAGE-18-HTML-TO-DESIGN.md`](docs/stages/STAGE-18-HTML-TO-DESIGN.md))*
- Stage 19.1 — Web to Frame Refinement (`Implementation Complete — Manual Visual Verification Pending`): [`docs/stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md`](docs/stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md) *(relative URL resolution, native `image/avif`, custom WOFF2 fonts & variable weight dedup, native rich text runs, Grid/Sticky/Fixed/Filter metadata, deduplicated diagnostics; **`254` JS modules**, **`63/63` EJS `CSP_CLEAN`**, live `games.hfplays.com` verified)*
- Stage 19.2 — Universal Font Import, Rich Text Color Editing & Web Reconstruction Fidelity (`Implementation Complete — Manual Visual Verification Pending`): [`docs/stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md`](docs/stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md) *(universal WOFF2/WOFF/TTF/OTF font manager API & handoff `@font-face`, 7 generic CSS fonts, mirrored rich-text live editor backdrop, HSL/HSLA & complex/repeating/multi-layer gradients, `IFRAME` placeholders, `backdrop-filter: blur()` fallback, grouped diagnostics; **`342/343` tests**, **`256` JS modules**)*
- Stage 19.3 — Web to Frame Typography Fidelity & HF Frame Demo Workspace (`Implementation Complete — Manual Visual Verification Pending`): [`docs/stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md`](docs/stages/STAGE-19.3-TYPOGRAPHY-DEMO-WORKSPACE.md) *(exact computed/variable typography preservation, descriptor-level missing font editing lock, zero-login `/demo/frame` IndexedDB workspace + `.hf-frame.json` packages + visitor-scoped `/api/demo/web-to-frame/*`, zero SQLite writes; **`5/5`** Stage 19.3 PASS, **`347/348`** tests, **`262` JS modules**)*
- Stage 20 — AI Design Agent System (`Deferred — Future Development`): [`docs/stages/STAGE-19-AGENT-SYSTEM.md`](docs/stages/STAGE-19-AGENT-SYSTEM.md)
- Master Context: [`docs/FULL/MASTER-PROJECT-CONTEXT.md`](docs/FULL/MASTER-PROJECT-CONTEXT.md)
- Full Documentation Index: [`docs/FULL/README.md`](docs/FULL/README.md)
- Stage 14.3–15 Reports: [`STAGE-14.3.md`](docs/stages/STAGE-14.3.md), [`STAGE-14.4.md`](docs/stages/STAGE-14.4.md), [`STAGE-14.5.md`](docs/stages/STAGE-14.5.md), [`STAGE-14.6.md`](docs/stages/STAGE-14.6.md), [`STAGE-14.7.md`](docs/stages/STAGE-14.7.md), [`STAGE-14.8.md`](docs/stages/STAGE-14.8.md), [`STAGE-15.md`](docs/stages/STAGE-15.md)
- Release Target: **Beta Release has been removed from the roadmap.** Development proceeds through **Stage 19 (Web to Frame)**, **Stage 21 (Production Hardening & Final Quality Assurance)**, and directly to **Stage 22 — HF Studio v1.0.0 Stable Release**. Stage 20 (AI Design Agent System) is deferred for future development.

