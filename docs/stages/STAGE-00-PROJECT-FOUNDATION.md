# STAGE 00 — PROJECT FOUNDATION

- **Status Stage**: `Approved`
- **Tanggal Pembaruan**: `2026-12-27`
- **Catatan Persetujuan Pengguna**: Pengguna menyetujui hasil Stage 00 dan mengizinkan dimulainya Stage 01 (dengan perubahan stack teknologi yang kemudian ditangani pada Stage 00.5).

---

## 1. Stage Overview & Objective
Stage 00 bertujuan memeriksa lingkungan pengembangan, membentuk struktur repositori modular untuk proyek **Figmi**, menyiapkan database SQLite beserta migrasi versi Drizzle ORM, membangun sistem dokumentasi awal di `docs/`, serta menyediakan shell aplikasi awal yang dapat dijalankan pada port `3000`.

## 2. Scope & Acceptance Criteria
- Pemeriksaan runtime Node.js, package tooling, dan dukungan SQLite.
- Pembentukan struktur direktori modular (`apps/web`, `apps/server`, `packages/*`, `database/*`, `storage/*`, `docs/*`).
- Konfigurasi database SQLite (`better-sqlite3`) + Drizzle ORM dengan migrasi SQL terversi.
- Penyediaan endpoint backend `/api/health` dan `/api/documents`.
- Penyediaan shell preview awal agar aplikasi dapat dijalankan dan diperiksa secara langsung.

## 3. Implementasi yang Benar-Benar Dilakukan
- Membuat konfigurasi root awal (`package.json`, `server.ts`, `drizzle.config.ts`, `vite.config.ts`, `tsconfig.json`, `metadata.json`, `index.html`, `.env.example`, `.gitignore`).
- Mengimplementasikan backend Fastify 5 pada port `3000` dengan middleware Vite untuk development dan `@fastify/static` untuk production.
- Mengimplementasikan koneksi SQLite (`./storage/figmi.db`) menggunakan `better-sqlite3` dan Drizzle ORM dengan pragma `WAL`, `foreign_keys = ON`, dan `busy_timeout = 5000`.
- Membuat skema awal 3 tabel (`documents`, `pages`, `assets`) dan migrasi `0000_initial_foundation.sql`.
- Membuat utilitas penyimpanan lokal (`storage/documents`, `storage/assets`, `storage/thumbnails`) dengan batas keamanan path (`resolveSafeStoragePath`).
- Membangun shell awal React/Vite/Tailwind (`apps/web/src/app/App.tsx`) dengan kontrol latar kanvas, zoom preview, dan verifikasi live `/api/health`.
- Menyiapkan sistem dokumentasi awal di `docs/`.

## 4. Daftar File yang Dibuat, Diubah, dan Dihapus
- **Dibuat (Stage 00)**:
  - `server.ts`, `drizzle.config.ts`
  - `apps/server/package.json`, `apps/server/src/{index.ts,api/health.ts,database/client.ts,database/migrate.ts,services/workspaceService.ts,storage/paths.ts}`
  - `apps/web/package.json`, `apps/web/src/{main.tsx,app/App.tsx,app/moduleRegistry.ts,styles/index.css}`
  - `packages/{shared,editor-core,canvas-engine,document-engine,graphics-engine,ui}/src/index.ts`
  - `database/schema/index.ts`, `database/migrations/0000_initial_foundation.sql`, `database/migrations/meta/{_journal.json,0000_snapshot.json}`
  - `docs/{PROJECT,ROADMAP,ARCHITECTURE,DATABASE,DESIGN_SYSTEM,DEVELOPMENT_LOG,CHANGELOG,DECISIONS,TESTING}.md`, `docs/stages/STAGE-00-FOUNDATION.md` *(kemudian distandarkan namanya menjadi `STAGE-00-PROJECT-FOUNDATION.md`)*
- **Diubah (Stage 00)**: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `metadata.json`, `.env.example`, `.gitignore`, `src/main.tsx`.
- **Dihapus (Stage 00)**: File template awal yang tidak terpakai `src/App.tsx` dan `src/index.css`.

## 5. Arsitektur & Keputusan Teknis Relevan
- **DEC-001**: Struktur workspace root terpadu dengan sub-direktori `apps/`, `packages/`, `database/`, dan `storage/`.
- **DEC-002 (Historical — Digantikan DEC-005)**: Penggunaan awal Fastify + React + Vite + Tailwind + TypeScript sebelum perubahan mandat stack oleh pengguna di Stage 00.5.
- **DEC-003**: Penggunaan `better-sqlite3` + Drizzle ORM dan migrasi SQL terversi di `database/migrations/`.
- **DEC-004**: Arah visual dark UI3 berdasarkan referensi screenshot pengguna (`#1E1E1E`, `#2C2C2C`, `#3A3A3A`, `#0D99FF`).

## 6. Fitur Selesai vs Pending
- **Selesai (pada Stage 00)**: Struktur repositori modular, inisialisasi SQLite + Drizzle ORM + migrasi `0000_initial_foundation.sql`, `/api/health`, `/api/documents`, utilitas storage aman, dan shell preview awal.
- **Pending / Diteruskan ke Stage Berikutnya**:
  - Migrasi stack ke Express + EJS + Vanilla JS (ditangani di Stage 00.5).
  - Antarmuka lengkap editor Figma UI3 (Stage 01).
  - Design system terpusat (Stage 02).
  - Document, Canvas, Selection, Tools, Text, History, Persistence, dan Engine lanjutan (Stage 03–17).

## 7. Hasil Pengujian & Bukti Aktual
- **Automated Tests (saat Stage 00)**:
  - `npm run lint` (`tsc --noEmit` strict): Lulus (0 error).
  - `npm run build` (`vite build`): Lulus (`dist/` terbangun).
  - `npm run db:migrate`: Lulus (`SQLite 3.54.1`, `1` applied migration, `3` tables).
  - Fastify `app.inject()` & HTTP check port `3000` (`/api/health`, `/api/documents`, `/`): Semua mengembalikan `200 OK` (`status: "ok"`, `database.connected: true`, `storage.ready: true`).
  - `bun audit`: 1 advisory moderat pada `esbuild <=0.24.2` (dependensi dev tooling; paket tersebut kemudian dihapus pada Stage 00.5).
- **Manual Tests**: Verifikasi visual shell awal pada preview port `3000`.
- **Pengujian yang Belum Dilakukan**: Pengujian browser headless otomatis tidak tersedia di lingkungan kontainer.

## 8. Known Issues & Keterbatasan
- Stack awal (React/Vite/Fastify/Tailwind/TS) pada Stage 00 kemudian digantikan oleh stack final pengguna pada Stage 00.5.
- Belum ada tree dokumen persisten atau interaksi kanvas penuh.

## 9. Dampak terhadap Stage Sebelumnya
- Stage 00 merupakan fondasi awal proyek sehingga menjadi basis bagi Stage 00.5 dan seluruh stage berikutnya.

---

### Navigasi Terkait
- [Kembali ke FULL Project](../FULL/FULL-PROJECT.md)
- [Stage Berikutnya: STAGE 00.5 — Architecture Migration](./STAGE-00-5-ARCHITECTURE-MIGRATION.md)
