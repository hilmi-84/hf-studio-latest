# STAGE 16 — PERFORMANCE & OPTIMIZATION

> **Status:** `In Progress — 16.2, 16.3 & 16.4 Approved; 16.5 & 16.6 Implementation Complete (Manual Visual Verification Pending)`  
> **Project / Product:** HF Studio / HF Frame  
> **Version Target:** `0.15.0` (`package.json` — zero schema migrations, zero new npm dependencies)  
> **Date:** `2026-12-29`  
> **Dependencies:** Stage 04 (`Approved`), Stage 13 (`Approved`), Stage 14/14.1 (`Approved`), Stage 14.3–14.8 (`Approved`), Stage 15 / 15.8 / 15.9 (`Implementation Complete — Manual Visual Verification Pending`)  
> **Completed Milestones:** [`Stage 16.1 — Performance Audit & Baseline Benchmark`](STAGE-16.1.md) (`Audit Complete`), [`Stage 16.2 — Performance Optimization Implementation`](STAGE-16.2.md) (`Approved`), [`Stage 16.3 — UI Virtualization & Document Persistence Optimization`](STAGE-16.3.md) (`Approved` — owner visual confirmation recorded), [`Stage 16.4 — Selection Duplication, Paste Here & Clipboard Priority`](STAGE-16.4.md) (`Approved` — owner visual confirmation recorded), [`Stage 16.5 — Performance, Optimization & Stability`](STAGE-16.5.md) (`Implementation Complete — Manual Visual Verification Pending`), [`Stage 16.6 — Alignment Guides & Precise Keyboard Nudging`](STAGE-16.6.md) (`Implementation Complete — Manual Visual Verification Pending`)  
> **Next Milestone:** Owner manual visual review of Stage 16.5 & Stage 16.6 (Selection Overlay, Smart Alignment Guides & Keyboard Nudging)

---

## 1. Stage Objective

Stage 16 addresses scalability, frame rate responsiveness, prototype interaction latency, asset delivery, server/database persistence performance, selection overlay readability, Smart Alignment Guides, and precise 1 px keyboard nudging across **HF Studio** and **HF Frame** without introducing prohibited frameworks, bundlers, TypeScript, or security regressions.

All work under Stage 16 preserves the fixed technology stack:
- **Node.js `22.24.0`**
- **Express 4** + **EJS 7**
- **Vanilla JavaScript ES Modules** + **Pure CSS3**
- **SQLite (`better-sqlite3`) + Drizzle ORM**

---

## 2. Milestones (Consolidated Roadmap Structure)

> **Catatan Konsolidasi Roadmap (2026-12-29):** Tiga milestone perencanaan lama (`16.5 Performance Audit`, `16.6 Targeted Optimization`, dan `16.7 Regression & Stability`) digabungkan menjadi satu milestone terpadu **`16.5 — Performance, Optimization & Stability`** dengan seluruh ruang lingkup dan histori hasil pengukuran tetap terjaga. Milestone baru **`16.6 — Alignment Guides & Precise Keyboard Nudging`** ditambahkan di atas Stage 16.5.

| Milestone | Scope | Status | Document |
| :--- | :--- | :--- | :--- |
| **`16.1`** | **Performance Audit & Baseline Benchmark** — Read-only architecture audit, reproducible Small/Medium/Large benchmarks, bottleneck classification (`Critical`/`High`/`Medium`/`Low`), security & regression guardrails, and prioritized optimization plan (zero runtime changes) | **`Audit Complete`** | [`docs/stages/STAGE-16.1.md`](STAGE-16.1.md) |
| **`16.2`** | **Performance Optimization Implementation** — P0/P1 optimizations (`getReadonlyNodeTree` & component lookup index, Preview single hit-test & rAF coalescing, viewport frustum culling, cached `CanvasPattern` grid, text measurer reuse, SVG/overlay pooling, route-scoped CSS, zero-dep Brotli/gzip compression & safe cache headers, and 80-row SSR layer cap) under full regression and benchmark gating | **`Approved`** | [`STAGE-16.2.md`](STAGE-16.2.md) · [`Checklist`](STAGE-16.2-VERIFICATION.md) |
| **`16.3`** | **UI Virtualization & Document Persistence Optimization** — Layers Panel fixed-height virtualization, server-side dirty-page SQLite persistence, request-scoped database query consolidation, and incremental Inspector/Dropdown DOM updates | **`Approved`** *(konfirmasi visual pemilik tercatat 2026-12-29)* | [`STAGE-16.3.md`](STAGE-16.3.md) |
| **`16.4`** | **Selection Duplication, Paste Here & Clipboard Priority** — Multi-selection duplicate fix, cursor-anchored Paste Here with zoom/pan bounding-box center, 3-tier clipboard priority (Internal > External Image > Native Text), context-menu frozen target, and full transactional Undo/Redo & persistence | **`Approved`** *(konfirmasi visual pemilik tercatat 2026-12-29)* | [`STAGE-16.4.md`](STAGE-16.4.md) |
| **`16.5`** | **Performance, Optimization & Stability** *(menggabungkan rencana lama 16.5 Audit, 16.6 Targeted Optimization, & 16.7 Regression & Stability)* — Perbaikan layout Selection Overlay & Dimension Label (unrotated, viewport-clamped, non-overlapping), Centered Item & Smart Alignment Guides dengan snapping terkontrol (`Alt` bypass), benchmark ulang menyeluruh, optimasi terarah berbasis bukti (`serializeDocument`, `hitTestPage` mask fast-path, read-only selection drag path), audit kebocoran memori (`--expose-gc`), dan verifikasi regresi/stabilitas penuh | **`Implementation Complete — Manual Visual Verification Pending`** | [`STAGE-16.5.md`](STAGE-16.5.md) |
| **`16.6`** | **Alignment Guides & Precise Keyboard Nudging** — Deduplikasi lintas-sumber garis Smart Alignment (`axis + koordinat` via `Map` O(1)), tie-breaking deterministik screen-space, pembedaan visual garis vertikal/horizontal/center/viewport-center, cleanup guide penuh pada selection change & nudge, read-only nudge hot path, serta isolasi fokus keyboard panah penuh untuk input/textarea/rename/text editor/menu/dialog/ARIA widgets | **`Implementation Complete — Manual Visual Verification Pending`** | [`STAGE-16.6.md`](STAGE-16.6.md) |
| **`16.6.1`** | **Smart Alignment Guides Visibility & Rendering Fix** — Root cause fix atribut DOM `hidden` pada `SVGSVGElement` (`removeAttribute`/`setAttribute`), `preserveAspectRatio="none"` + `viewBox` presisi, traversal sibling kedalaman >= 3 (`parentAncestorIds`), re-sync `smartGuidesOverlay` pada `syncAllOverlays()`, `?rev=16.6.1` cache-busting, dan strict W3C SVG regression suite (`4/4`, total `296/296`) | **`Implementation Complete — Manual Visual Verification Pending`** | [`STAGE-16.6.1.md`](STAGE-16.6.1.md) |

---

## 3. Baseline Summary from Stage 16.1

Reproducible Stage 16.1 benchmarks across **Small (`2` frames / `20` nodes)**, **Medium (`25` frames / `275` nodes)**, and **Large (`100` frames / `1,590` nodes)** documents exposed clear structural scaling bottlenecks while confirming zero application or test regressions (`252/252` `npm test` PASS, `203` JS modules lint clean, `storage/hf-studio.db` healthy):

- **Critical — Per-Frame Deep Cloning & Unindexed Component Lookups**: `renderer.js` calls `documentEngine.getNodeTree()` (`structuredClone` on every node in the active page) on every animation frame, consuming **`18.270 ms` median** out of **`32.960 ms` median** total CPU `renderFrame` time on a `1,590`-node page, compounded by O(N) `findMainComponentByIdInStore()` full-store scans per `INSTANCE`.
- **Critical — Prototype Preview 4× Redundant Tree Cloning & Hit-Testing**: `prototypePreview.js` invokes `findInteractiveNodeForTrigger()` four separate times per `pointermove`, totaling **`78.474 ms` median (`101.830 ms` p95)** on a `1,590`-node page.
- **High — Zero Viewport Culling, Uncached Grid/Overlay Rebuilds, Synchronous Drag Loops**: Drawing `15,479` Canvas 2D calls per Large frame (`1,805.997 ms` per 60 pan frames), wiping and rebuilding ruler/selection/prototype SVG DOM children per camera or drag frame, and running un-throttled synchronous wheel re-renders with backing-store-resetting `canvas.width = ...` assignments.
- **High — Uncompressed Multi-File Asset Waterfall & ~4.06 MB Large-Doc Editor SSR**: Serving **`111`** unbundled ES modules (`1,326,596` bytes) + **`18`** synchronous CSS stylesheets (`205,093` bytes, including `97,703`-byte `editor.css` on non-editor routes) with zero HTTP compression and `Cache-Control: public, max-age=0`, while Large editor SSR (`GET /files/frame/:uuid`) grows to **`4,061,312` bytes** (`224.932 ms` median) from double-embedding both JSON and SSR `<li>` trees.

Full baseline data, line-level citations, bottleneck classifications, and security/regression invariants live in [`docs/stages/STAGE-16.1.md`](STAGE-16.1.md). Stage 16.5 follow-up audit & BEFORE/AFTER measurements live in [`docs/stages/STAGE-16.5.md`](STAGE-16.5.md). Stage 16.6 enhancements live in [`docs/stages/STAGE-16.6.md`](STAGE-16.6.md).

---

## 4. Preservation Constraints

- **Stage 15 Status Preserved**: [Stage 15](STAGE-15.md), [Stage 15.8](STAGE-15.8.md), and [Stage 15.9](STAGE-15.9.md) retain `Implementation Complete — Manual Visual Verification Pending` until owner manual visual review is completed.
- **Stage 14.8, 16.3, 16.4 Visual Approvals Recorded**: Updated to `Approved` based on explicit owner visual confirmation on `2026-12-29`.
- **Stage 16.5 & 16.6 Status Governance**: Both stop at `Implementation Complete — Manual Visual Verification Pending` until owner completes visual review in a live browser.
