# STAGE 00.5 — ARCHITECTURE MIGRATION

- **Status Stage**: `Approved`
- **Tanggal Pembaruan**: `2026-12-27`
- **Catatan Persetujuan Pengguna**: Perubahan stack teknologi dimandatkan langsung oleh pengguna sebelum Stage 01 dan disetujui implementasinya sebagai basis Stage 01 dan seterusnya.

---

## 1. Stage Overview & Objective
Stage 00.5 memigrasikan seluruh codebase Stage 00 dari stack awal (React + TypeScript + Vite + Fastify + Tailwind CSS) ke stack final yang diwajibkan pengguna: **Node.js + Express.js + EJS + HTML5 + CSS3 murni + Vanilla JavaScript ES Modules + SQLite (`better-sqlite3`) + Drizzle ORM**, tanpa tool build frontend.

## 2. Scope & Acceptance Criteria
- Menghapus seluruh dependensi dan konfigurasi framework frontend/build tool (React, Vite, Tailwind, Fastify, TypeScript, tsx, esbuild, lucide-react).
- Mengganti server ke Express.js 4 dengan view engine EJS 7 pada port `3000`.
- Mengonversi modul backend, skema database, konfigurasi Drizzle, dan paket shared ke JavaScript ES Modules (`.js`).
- Mempertahankan `./storage/figmi.db`, `./storage/{documents,assets,thumbnails}/`, migrasi `0000_initial_foundation.sql`, serta kontrak API `/api/health` dan `/api/documents`.
- Menjaga aplikasi tetap runnable dan terverifikasi lewat `node --check` (`scripts/check-syntax.js`).

## 3. Implementasi yang Benar-Benar Dilakukan
- Menghapus seluruh file TypeScript/React/Vite/Fastify (`server.ts`, `drizzle.config.ts`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/`, `apps/web/src/`) beserta paket npm terkait dari `package.json`.
- Membuat `server.js`, `drizzle.config.js`, dan `scripts/check-syntax.js`.
- Membangun ulang layer Express pada `apps/server/src/` (`app.js`, `index.js`, `config/env.js`, `routes/apiRoutes.js`, `controllers/healthController.js`, `middleware/errorHandler.js`, `services/workspaceService.js`, `database/client.js`, `database/migrate.js`, `storage/paths.js`).
- Mengonversi `database/schema/index.js` dan `packages/*/src/index.js` ke JavaScript ES Modules.
- Menyediakan routing web EJS (`apps/web/routes/webRoutes.js`), template dasar (`views/layouts/head.ejs`, `foot.ejs`, `pages/index.ejs`, `pages/not-found.ejs`), token CSS awal (`tokens.css`), shell CSS (`shell.css`), dan modul ESM klien awal (`shell.js`).

## 4. Daftar File yang Dibuat, Diubah, dan Dihapus
- **Dibuat**:
  - `server.js`, `drizzle.config.js`, `scripts/check-syntax.js`
  - `apps/server/src/{app.js,index.js,config/env.js,routes/apiRoutes.js,controllers/healthController.js,middleware/errorHandler.js,services/workspaceService.js,database/client.js,database/migrate.js,storage/paths.js}`
  - `apps/web/routes/webRoutes.js`, `apps/web/views/{layouts/head.ejs,layouts/foot.ejs,pages/index.ejs,pages/not-found.ejs}`
  - `apps/web/public/css/{tokens.css,shell.css}`, `apps/web/public/js/core/shell.js` *(shell awal Stage 00.5 digantikan oleh modul Stage 01)*
  - `database/schema/index.js`, `packages/{shared,editor-core,canvas-engine,document-engine,graphics-engine,ui}/src/index.js`
  - `docs/stages/STAGE-00-5-ARCHITECTURE-MIGRATION.md`
- **Diubah**: `package.json`, `docs/{PROJECT,ROADMAP,ARCHITECTURE,DATABASE,DECISIONS,DEVELOPMENT_LOG,CHANGELOG,TESTING}.md`.
- **Dihapus**: `index.html`, `vite.config.ts`, `tsconfig.json`, `server.ts`, `drizzle.config.ts`, `src/`, `apps/web/src/`, seluruh file `.ts`/`.tsx` di `apps/server/` dan `packages/`, serta dependensi React/Vite/Fastify/Tailwind/TS.

## 5. Arsitektur & Keputusan Teknis Relevan
- **DEC-005**: Mengganti keputusan `DEC-002` (Fastify + Vite + React + TS) menjadi Express 4 + EJS 7 + Pure CSS3 + Vanilla JS ES Modules tanpa build step frontend, sambil mempertahankan `better-sqlite3` dan `drizzle-orm` (`DEC-003`).

## 6. Fitur Selesai vs Pending
- **Selesai**: Server Express + EJS pada port `3000`, static asset serving (`/static`, `/packages`), migrasi skema & DB SQLite utuh, REST `/api/health` dan `/api/documents`, serta skrip verifikasi sintaks `check-syntax.js`.
- **Pending**: Pembuatan UI lengkap Figma UI3 (Stage 01) dan design system modular (Stage 02).

## 7. Hasil Pengujian & Bukti Aktual
- **Automated Tests**:
  - `npm run lint` & `npm run build` (`scripts/check-syntax.js`): Lulus (`21` file `.js` diverifikasi dengan 0 error).
  - `npm run db:migrate` & `npx drizzle-kit check`: Lulus (SQLite `3.54.1`, `1` migrasi diterapkan, `3` tabel utuh).
  - HTTP Check port `3000`: `GET /` (`200`), `GET /static/css/tokens.css` (`200`), `GET /static/js/core/shell.js` (`200`), `GET /api/health` (`200`), `GET /api/documents` (`200`).
- **Manual Tests**: Verifikasi respons render HTML EJS pada port `3000`.
- **Pengujian yang Belum Dilakukan**: Pengujian headless browser tidak dijalankan karena Playwright/Chromium tidak tersedia.

## 8. Known Issues & Keterbatasan
- File `shell.css` dan `shell.js` pada stage ini masih berupa kerangka transisi sebelum digantikan oleh antarmuka lengkap pada Stage 01.

## 9. Dampak terhadap Stage Sebelumnya
- Mengganti layer server HTTP dan rendering frontend dari Stage 00 tanpa merusak database `./storage/figmi.db` maupun skema migrasi `0000_initial_foundation.sql`.

---

### Navigasi Terkait
- [Kembali ke FULL Project](../FULL/FULL-PROJECT.md)
- [Stage Sebelumnya: STAGE 00 — Project Foundation](./STAGE-00-PROJECT-FOUNDATION.md)
- [Stage Berikutnya: STAGE 01 — Figmi Editor UI](./STAGE-01-EDITOR-UI.md)
