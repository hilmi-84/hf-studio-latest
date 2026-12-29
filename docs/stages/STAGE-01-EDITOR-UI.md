# STAGE 01 — FIGMI EDITOR UI

- **Status Stage**: `Approved`
- **Tanggal Pembaruan**: `2026-12-27`
- **Catatan Persetujuan Pengguna**: Stage 01 telah diselesaikan dan disetujui pengguna untuk melanjutkan implementasi ke **Stage 02 — Design System**.

---

## 1. Stage Overview & Objective
Stage 01 membangun ulang antarmuka lengkap editor desain Figmi bergaya Figma UI3 dark mode di atas arsitektur Express + EJS + CSS3 + Vanilla JS ES Modules, lengkap dengan navigasi workspace, kanvas interaktif (pan & zoom), hierarki layer sampel, dan inspector properti.

## 2. Scope & Acceptance Criteria
- Top application bar dengan menu utama, judul dokumen, status SQLite, kontrol undo/redo placeholder, dropdown zoom, tombol present & share placeholder.
- Left tool rail dengan 11 alat gambar/navigasi serta tombol toggle sidebar.
- Left sidebar dengan tab `Layers` dan `Assets`, daftar `Pages` sampel, hierarki layer bersarang (expand/collapse, seleksi, visibilitas, lock), dan pencarian aset lokal.
- Canvas viewport dengan grid, ruler horizontal/vertikal, artboard sampel `Hero Landing` (14 node), selection overlay, zoom berbasis kursor, dan pan (`Space+Drag`, `Hand`, wheel).
- Floating bottom toolbar tersinkronisasi dengan tool rail dan pintasan keyboard.
- Right inspector dengan tab `Design`/`Prototype`, section posisi/dimensi/constraints/appearance/fill/page-bg/stroke/effects/export.
- Context menu klik kanan dan floating tooltip.

## 3. Implementasi yang Benar-Benar Dilakukan
- Membuat sprite SVG lokal (`svg-sprite.ejs`) dan logo (`figmi-mark.svg`).
- Menyusun partial EJS untuk seluruh area editor (`topbar.ejs`, `tool-rail.ejs`, `left-sidebar.ejs`, `canvas-viewport.ejs`, `bottom-toolbar.ejs`, `right-inspector.ejs`, `context-menu.ejs`, `tooltip.ejs`).
- Menulis stylesheet editor (`apps/web/public/css/editor.css`) di atas `tokens.css`.
- Mengimplementasikan 12 modul Vanilla JS ES Modules: `core/` (`app.js`, `eventBus.js`, `state.js`, `keyboard.js`), `components/` (`toolbar.js`, `sidebar.js`, `inspector.js`, `contextMenu.js`, `tooltip.js`), dan `editor/` (`viewport.js`, `zoom.js`, `pan.js`).
- Menghapus file transisi Stage 00.5 (`shell.css`, `shell.js`) setelah digantikan modul Stage 01.

## 4. Daftar File yang Dibuat, Diubah, dan Dihapus
- **Dibuat**:
  - `apps/web/public/icons/figmi-mark.svg`, `apps/web/public/css/editor.css`
  - `apps/web/public/js/core/{app.js,eventBus.js,state.js,keyboard.js}`
  - `apps/web/public/js/components/{toolbar.js,sidebar.js,inspector.js,contextMenu.js,tooltip.js}`
  - `apps/web/public/js/editor/{viewport.js,zoom.js,pan.js}`
  - `apps/web/views/partials/{svg-sprite.ejs,topbar.ejs,tool-rail.ejs,left-sidebar.ejs,canvas-viewport.ejs,bottom-toolbar.ejs,right-inspector.ejs}`
  - `apps/web/views/components/{context-menu.ejs,tooltip.ejs}`
  - `docs/stages/STAGE-01-EDITOR-UI.md`
- **Diubah**: `apps/web/routes/webRoutes.js`, `apps/web/views/layouts/head.ejs`, `apps/web/views/pages/index.ejs`, `apps/server/src/services/workspaceService.js`, serta dokumentasi di `docs/`.
- **Dihapus**: `apps/web/public/css/shell.css`, `apps/web/public/js/core/shell.js`.

## 5. Arsitektur & Keputusan Teknis Relevan
- Komunikasi antar panel dan kanvas menggunakan pub/sub `eventBus.js` dan state klien `state.js` (`14` sample nodes, `3` sample pages) tanpa state global tersembunyi atau handler inline `on*=` pada EJS.
- Semua interaksi UI diikat melalui atribut `data-*` (`data-tool`, `data-action`, `data-layer-id`, `data-canvas-node`, `data-prop-input`, dll.).

## 6. Fitur Selesai vs Pending
- **Selesai**:
  - Seluruh shell UI3, sinkronisasi tool rail & bottom toolbar, keyboard shortcuts (`V`, `F`, `R`, `O`, `L`, `P`, `T`, `H`, `C`, `Shift+S/L/0/1`, `Ctrl+\`, `Ctrl++/−/0`, `Space` pan).
  - Switching tab Sidebar & Inspector, switching halaman sampel (`HF Plays`, `Noktura`, `TikTok`), expand/collapse/hide/lock layer, filter aset, pan & zoom kanvas, preview live opacity, fill, dan page background, serta context menu klik kanan.
- **Pending / Placeholder UI**:
  - Pembuatan objek nyata pada kanvas oleh tool gambar (Stage 07/09), Document Engine (Stage 03), Undo/Redo riwayat perintah (Stage 10), penyimpanan CRUD penuh (Stage 11), Prototype Player (Stage 15), dan Share kolaborasi.

## 7. Hasil Pengujian & Bukti Aktual
- **Automated Tests**:
  - `npm run lint` & `npm run build` (`check-syntax.js`): Lulus (`32` modul JS terverifikasi tanpa error).
  - Live HTTP Check port `3000`: Seluruh 17 request (`/`, 2 CSS, 1 SVG, 12 JS modules, `/api/health`, `/api/documents`) mengembalikan `200 OK`.
  - Pengecekan struktur HTML: 8 area editor hadir dan `0` atribut inline `on*=`.
  - Pengecekan ESM Node (`eventBus.js`, `state.js`): Berjalan bersih (`tool: move`, `nodes: 14`).
- **Manual Tests**: Verifikasi tata letak UI3 pada preview port `3000`.
- **Pengujian yang Belum Dilakukan**: Otomasi klik browser headless tidak dijalankan karena Chromium/Playwright tidak terinstal pada kontainer.

## 8. Known Issues & Keterbatasan
- Styling komponen masih terkumpul dalam `editor.css` dengan beberapa gaya inline `style=` pada swatch warna inspector dan duplikasi logika tab/dropdown (kemudian direfaktor pada Stage 02).
- `sidebar.js` pada Stage 01 hanya mengikat tombol `toggle-sidebar` pertama dengan `querySelector` (diperbaiki pada Stage 02).

## 9. Dampak terhadap Stage Sebelumnya
- Menggantikan halaman shell minimalis Stage 00.5 dengan editor UI penuh, sementara tetap mempertahankan backend Express, EJS, API `/api/health` & `/api/documents`, serta SQLite DB dari Stage 00/00.5.

---

### Navigasi Terkait
- [Kembali ke FULL Project](../FULL/FULL-PROJECT.md)
- [Stage Sebelumnya: STAGE 00.5 — Architecture Migration](./STAGE-00-5-ARCHITECTURE-MIGRATION.md)
- [Stage Berikutnya: STAGE 02 — Design System](./STAGE-02-DESIGN-SYSTEM.md)
