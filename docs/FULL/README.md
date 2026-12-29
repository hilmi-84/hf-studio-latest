# HF Studio — FULL Cumulative Documentation Index

*(Umbrella platform **HF Studio** featuring **HF Frame**; sebelumnya bernama **HF Fig** sebelum Stage 14.3 dan **Figmi** sebelum Stage 03)*

Folder `docs/FULL/` merupakan **catatan proyek kumulatif** (*single cumulative source of truth*) proyek dari Stage 00 hingga **Stage 19 — Web to Frame** (`package.json: 0.16.0`, **`7/7`** Stage 19 + Toolbar PASS, **`334/334`** total tests PASS across **`59`** suites, **`251` JS modules**, **`63/63` EJS views `CSP_CLEAN`**; Stage 17 **`Approved`**; Stage 18, Stage 18.5 & Stage 19 **`Implementation Complete — Manual Visual Verification Pending`**; Stage 18.6 **`Implementation Partially Complete — Runtime Migration Pending`** [`Node.js v22.24.0` aktif vs target `26.15.1`, isolated `26.15.1` verified pre-Stage 19 `330/330`]; Stage 20 **AI Design Agent System** **`Deferred — Future Development`**; Stage 21 **Production Hardening & Final QA** & Stage 22 **HF Studio v1.0.0 Stable Release** **`Planned`**). Catatan inti terbaru berada di [docs/ROADMAP.md](../ROADMAP.md), [FULL-ROADMAP.md](./FULL-ROADMAP.md), [MASTER-PROJECT-CONTEXT.md](./MASTER-PROJECT-CONTEXT.md), [docs/PROJECT.md](../PROJECT.md), [docs/DATABASE.md](../DATABASE.md), [docs/ARCHITECTURE.md](../ARCHITECTURE.md), [STAGE-17.md](../stages/STAGE-17.md), [STAGE-18.md](../stages/STAGE-18.md), [STAGE-18.5.md](../stages/STAGE-18.5.md), [STAGE-18.6.md](../stages/STAGE-18.6.md), [STAGE-19-WEB-TO-FRAME.md](../stages/STAGE-19-WEB-TO-FRAME.md), dan [STAGE-18-18.5-18.6-VERIFICATION.md](../stages/STAGE-18-18.5-18.6-VERIFICATION.md).

> **Release Target (`HF Studio v1.0.0 — Stable Release`):** Program **Beta Release (Closed Beta / Open Beta)** telah **dihapus** dari roadmap resmi. Pengembangan menargetkan penyelesaian seluruh fitur v1.0.0, **Stage 21 (Production Hardening & Final Quality Assurance)**, lalu rilis langsung **Stage 22 — HF Studio v1.0.0 — Stable Release**. **Stage 20 (AI Design Agent System)** berstatus **`Deferred — Future Development`**.

## Daftar Dokumen FULL
| Dokumen | Cakupan Kumulatif |
| :--- | :--- |
| [MASTER-PROJECT-CONTEXT.md](./MASTER-PROJECT-CONTEXT.md) | **Dokumen konteks tunggal siap salin (*copy-ready*)** yang merangkum seluruh proyek secara mandiri hingga Stage 19 (`0.16.0`, `334/334` tests across `59` suites, `251` JS modules, DB, rute Web/API, roadmap resmi Stage 00–22, aturan Beta, dan status runtime `v22.24.0` vs target `26.15.1`) |
| [FULL-PROJECT.md](./FULL-PROJECT.md) | Identitas platform HF Studio & HF Frame, stack final, ringkasan status seluruh stage (`00`–`22` tanpa Beta), fitur tersedia vs rencana, struktur direktori aktual, status DB & pengujian |
| [FULL-ARCHITECTURE.md](./FULL-ARCHITECTURE.md) | Arsitektur backend Express, rendering EJS, core engines (`document`, `canvas`, `text`, `graphics`, `editor-core`, `shared`), Image Crop & Topbar (`Stage 18.6`), Developer Mode (`Stage 18` + `Stage 18.5`), Web to Frame (`Stage 19`), alur request, dan keputusan teknis (`DEC-001`–`DEC-030`) |
| [FULL-DATABASE.md](./FULL-DATABASE.md) | Engine SQLite (`better-sqlite3`), Drizzle ORM, pragma, 7 tabel, 4 migrasi (`0000`–`0003`), indeks Stage 11, drift FK historis (`DEC-021`), `maintenance.js`/`db-maintenance.js`, backup terverifikasi, baseline Opsi B (`DEC-022`), migrasi `hf-studio.db`, dan status DB aktual |
| [FULL-DESIGN-SYSTEM.md](./FULL-DESIGN-SYSTEM.md) | Basis visual UI3 dark mode, emblem HF Frame & logo HF Studio, token CSS (`--hf-fig-*`, `.hf-fig-*`), arsitektur CSS modular, komponen EJS (incl. `custom-dropdown.ejs` & `web-to-frame-modal.ejs`), `landing.css`, Image Crop overlay (`imageCropOverlay.js`), topbar `v0.16.0`, dan controller JS aksesibel |
| [FULL-FEATURES.md](./FULL-FEATURES.md) | Matriks eksplisit status setiap fitur (`Implemented`, `UI Preview / Placeholder`, `Planned`) termasuk Prototyping/Export/Share (Stage 15), Performance (Stage 16), QA (Stage 17), Developer Mode & Handoff Refinement (Stage 18 & 18.5), Image Crop & Topbar (Stage 18.6), Web to Frame (Stage 19), serta scope ditangguhkan Stage 20 |
| [FULL-CHANGELOG.md](./FULL-CHANGELOG.md) | Riwayat perubahan kumulatif lintas versi dari Stage 00 (`0.1.0`) hingga Stage 19 (`package.json: 0.16.0`) |
| [FULL-TESTING.md](./FULL-TESTING.md) | Catatan pengujian lengkap yang memisahkan *Automated Tests*, *Manual / Live Preview Tests*, dan *Not Performed*, beserta output aktual hingga Stage 19 (`334/334` tests across `59` suites, `251` JS modules, `63/63` EJS CSP clean) |
| [FULL-ROADMAP.md](./FULL-ROADMAP.md) | Peta jalan resmi lengkap Stage 00–22 (tanpa Beta; **Stage 19 Web to Frame**, **Stage 20 Deferred**, **Stage 21 Production Hardening**, **Stage 22 Stable Release v1.0.0**) dengan ketergantungan, status terstandar, dan tautan ke dokumentasi per-stage |

## Dokumentasi Per-Stage (`docs/stages/`)
- [STAGE 00 — Project Foundation](../stages/STAGE-00-PROJECT-FOUNDATION.md) (`Approved`)
- [STAGE 00.5 — Architecture Migration](../stages/STAGE-00-5-ARCHITECTURE-MIGRATION.md) (`Approved`)
- [STAGE 01 — Editor UI](../stages/STAGE-01-EDITOR-UI.md) (`Approved`)
- [STAGE 02 — Design System](../stages/STAGE-02-DESIGN-SYSTEM.md) (`Approved`)
- [STAGE 03 — Document Engine + HF Fig Rebranding](../stages/STAGE-03-DOCUMENT-ENGINE.md) (`Approved`)
- [STAGE 04 — Canvas Engine](../stages/STAGE-04-CANVAS-ENGINE.md) (`Approved`)
- [STAGE 05 — Selection Engine](../stages/STAGE-05-SELECTION-ENGINE.md) (`Approved`)
- [STAGE 06 — Layers Panel](../stages/STAGE-06-LAYERS-PANEL.md) (`Approved`)
- [STAGE 06.5 — Workspace Panel System & Bottom Toolbar Improvement](../stages/STAGE-06-5-WORKSPACE-PANEL-TOOLBAR.md) (`Approved`)
- [STAGE 07 — Shapes & Drawing Tools](../stages/STAGE-07-SHAPES-DRAWING-TOOLS.md) (`Approved`)
- [STAGE 08 — Properties Panel](../stages/STAGE-08-PROPERTIES-PANEL.md) (`Approved`)
- [STAGE 09 — Text Engine](../stages/STAGE-09-TEXT-ENGINE.md) (`Approved`)
- [STAGE 10 — Undo / Redo System](../stages/STAGE-10.md) (`Approved`)
- [STAGE 10.5 — Multi-User Auth, Admin, File Workspace & Landing](../stages/STAGE-10.5.md) (`Approved`)
- [STAGE 10.6 — Routing & Project Identity Stabilization](../stages/STAGE-10.6.md) (`Approved`)
- [STAGE 10.6.1 / 10.6.2 — URL Fragment Cleanup & Refresh Audit](../stages/STAGE-10.6.1.md) (`Approved`)
- [STAGE 10.7 — Account Dropdown & Global Dropdown Standardization](../stages/STAGE-10.7.md) (`Approved`)
- [STAGE 10.8 — Files Workspace UX](../stages/STAGE-10.8.md) (`Approved`)
- [STAGE 10.9 — Admin Console UI Alignment](../stages/STAGE-10.9.md) (`Approved`)
- [STAGE 10.10 — Files Workspace Multi-Select, Drag & Drop & Canonical URL Structure](../stages/STAGE-10.10.md) (`Approved`)
- [STAGE 10.11 — Landing Page Redesign](../stages/STAGE-10.11.md) (`Approved`)
- [STAGE 11 — Database & Persistence Extensions (+ 11.1 Audit & 11.2 Finalization)](../stages/STAGE-11.md) (`Approved`)
- [STAGE 12 — File Management](../stages/STAGE-12.md) (`Approved`)
- [STAGE 13 — Advanced Graphics (+ 13.1 Pen Tool Lifecycle Fix)](../stages/STAGE-13.md) (`Approved`)
- [STAGE 14 — Component System](../stages/STAGE-14.md) (`Approved`)
- [STAGE 14.1 — Component Lifecycle Bug Fix & Figma-Aligned UI](../stages/STAGE-14-1.md) (`Approved`)
- [STAGE 14.2 — Workspace UX Refinement](../stages/STAGE-14.2.md) (`Ready for Review`)
- [STAGE 14.3 — HF Studio Foundation & Full Rebranding](../stages/STAGE-14.3.md) (`Approved`)
- [STAGE 14.4 — Unified Multi-Product Files Workspace](../stages/STAGE-14.4.md) (`Approved`)
- [STAGE 14.5 — Workspace Simplification & Unified Create Menu](../stages/STAGE-14.5.md) (`Approved`)
- [STAGE 14.6 — Unified Product Filter Dropdown](../stages/STAGE-14.6.md) (`Approved`)
- [STAGE 14.7 — HF Frame Unified Sidebar Search](../stages/STAGE-14.7.md) (`Approved`)
- [STAGE 14.8 — Image Import & Asset Placement](../stages/STAGE-14.8.md) (`Approved`)
- [STAGE 15 — HF Frame Prototyping, Export & Sharing System](../stages/STAGE-15.md) *(incl. **15.8** & **15.9**)* (`Implementation Complete — Manual Visual Verification Pending`)
  - [STAGE 15.8 — Prototype Connection Handle Visibility & Overlay Stabilization](../stages/STAGE-15.8.md) (`Implementation Complete — Manual Visual Verification Pending`)
  - [STAGE 15.9 — Per-Frame Prototype Flows, Scroll Overflow Preferences & Flow Replacement](../stages/STAGE-15.9.md) (`Implementation Complete — Manual Visual Verification Pending`)
- [STAGE 16 — Performance & Optimization](../stages/STAGE-16.md) (`In Progress — 16.2, 16.3 & 16.4 Approved; 16.5–16.7 Implementation Complete — Manual Visual Verification Pending`)
  - [STAGE 16.1 — Performance Audit & Baseline Benchmark](../stages/STAGE-16.1.md) (`Audit Complete`)
  - [STAGE 16.2 — Performance Optimization Implementation](../stages/STAGE-16.2.md) (`Approved`)
  - [STAGE 16.2 — Manual Visual Verification Checklist](../stages/STAGE-16.2-VERIFICATION.md) (`Approved`)
  - [STAGE 16.3 — UI Virtualization & Document Persistence Optimization](../stages/STAGE-16.3.md) (`Approved`)
  - [STAGE 16.4 — Selection Duplication, Paste Here & Clipboard Priority](../stages/STAGE-16.4.md) (`Approved`)
  - [STAGE 16.5 — Performance, Optimization, Stability & Smart Alignment Guides](../stages/STAGE-16.5.md) (`Implementation Complete — Manual Visual Verification Pending`)
  - [STAGE 16.6 — Alignment Guides & Precise Keyboard Nudging](../stages/STAGE-16.6.md) (`Implementation Complete — Manual Visual Verification Pending`)
  - [STAGE 16.6.1 — Smart Alignment Guides Visibility & Rendering Fix](../stages/STAGE-16.6.1.md) (`Implementation Complete — Manual Visual Verification Pending`)
  - [STAGE 16.7 — Product-Specific EJS View Separation](../stages/STAGE-16.7.md) (`Implementation Complete — Manual Visual Verification Pending`)
- [STAGE 17 — Quality Assurance](../stages/STAGE-17.md) (`Approved` · [Handoff](../stages/STAGE-17-HANDOFF.md))
- [STAGE 18 — Developer Mode & Design Handoff](../stages/STAGE-18.md) (`Implementation Complete — Manual Visual Verification Pending` · [Handoff](../stages/STAGE-18-HANDOFF.md))
- [STAGE 18.5 — Developer Mode & Editor UI Refinement](../stages/STAGE-18.5.md) (`Implementation Complete — Manual Visual Verification Pending` · [Handoff](../stages/STAGE-18.5-HANDOFF.md))
- [STAGE 18.6 — Image Editing & Crop Tools + Top Navigation Refinement + Node.js 26 Migration](../stages/STAGE-18.6.md) (`Implementation Partially Complete — Runtime Migration Pending` · [Handoff](../stages/STAGE-18.6-HANDOFF.md))
- [STAGE 19 — Web to Frame](../stages/STAGE-19-WEB-TO-FRAME.md) (`Implementation Complete — Manual Visual Verification Pending` · *supersedes historical draft* [`STAGE-18-HTML-TO-DESIGN.md`](../stages/STAGE-18-HTML-TO-DESIGN.md))
  - [STAGE 19.1 — Web to Frame Reconstruction, Asset Extraction & Typography Refinement](../stages/STAGE-19.1-WEB-TO-FRAME-REFINEMENT.md) (`Implementation Complete — Manual Visual Verification Pending`)
  - [STAGE 19.2 — Universal Font Import, Rich Text Color Editing & Web Reconstruction Fidelity](../stages/STAGE-19.2-UNIVERSAL-FONT-RICH-TEXT-FIDELITY.md) (`Implementation Complete — Manual Visual Verification Pending`)
- [STAGE 20 — AI Design Agent System](../stages/STAGE-19-AGENT-SYSTEM.md) (`Deferred — Future Development`)
- STAGE 21 — Production Hardening & Final Quality Assurance (`Planned`)
- STAGE 22 — Stable Release `HF Studio v1.0.0` (`Planned`)

## Protokol Pembaruan Wajib
Setiap kali ada perubahan kode atau penyelesaian stage di masa mendatang:
1. Implementasikan perubahan kode.
2. Jalankan pengujian yang relevan (`npm test`, `npm run build`, `npm run lint`, `npm run db:migrate`, HTTP checks).
3. Perbarui file terkait di `docs/stages/`.
4. Perbarui seluruh file terdampak di `docs/FULL/` (termasuk [MASTER-PROJECT-CONTEXT.md](./MASTER-PROJECT-CONTEXT.md)).
5. Perbarui dokumen utama di `docs/` bila relevan.
6. Verifikasi konsistensi antara source code, `docs/stages/`, dan `docs/FULL/`.
