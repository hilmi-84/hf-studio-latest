# STAGE 02 — DESIGN SYSTEM

- **Status Stage**: `Ready for Review`
- **Tanggal Pembaruan**: `2026-12-27`
- **Catatan Persetujuan Pengguna**: Menunggu review dan persetujuan eksplisit dari pengguna sebelum memulai Stage 03.

---

## 1. Stage Overview & Objective
Stage 02 membangun design system terpusat, modular, reusable, dan aksesibel untuk Figmi berdasarkan estetika Figma UI3 dark mode. Seluruh token desain, stylesheet komponen CSS, komponen EJS, dan controller Vanilla JS dipisahkan secara terstruktur sambil mempertahankan 100% fungsionalitas editor Stage 01.

## 2. Scope & Acceptance Criteria
- Tokenisasi lengkap pada `tokens.css` (warna permukaan, aksen, teks, border, focus ring, tipografi, spasi, ukuran kontrol & ikon, radius, shadow, z-index, transisi).
- Pemisahan CSS menjadi modul dasar, layout responsif desktop-first, 11 stylesheet komponen, `editor.css` yang dirampingkan, dan `utilities.css`.
- Penyediaan komponen EJS reusable (`button`, `icon-button`, `input`, `dropdown`, `tab`, `panel-section`, `checkbox`, `color-control`, `modal`).
- Penyediaan modul JS Vanilla reusable dengan dukungan keyboard/ARIA dan guard anti-inisialisasi ganda.
- Integrasi ke seluruh editor Stage 01 tanpa inline `style=` maupun `on*=` di template EJS.

## 3. Implementasi yang Benar-Benar Dilakukan
- Memperluas `apps/web/public/css/tokens.css` dan memecah styling menjadi 17 file CSS berurutan di `apps/web/views/layouts/head.ejs`.
- Menambahkan breakpoint responsif desktop (`<=1120px`, `<=900px`, `<=740px`) pada `layout.css`.
- Membuat 9 komponen EJS baru di `apps/web/views/components/` dan 10 sub-partial inspector di `apps/web/views/partials/inspector/`.
- Menambahkan simbol `#ico-close` ke `svg-sprite.ejs` dan peran ARIA `menuitem`/`separator` ke `context-menu.ejs`.
- Mengimplementasikan 7 modul JS baru (`button.js`, `dropdown.js`, `tabs.js`, `checkbox.js`, `colorPicker.js`, `panelSection.js`, `modal.js`) dan memperbarui `tooltip.js`, `contextMenu.js`, `toolbar.js`, `sidebar.js`, `inspector.js`, `app.js`, serta `viewport.js`.
- Memperbaiki bug pengikatan ganda tombol `toggle-sidebar` (`querySelectorAll`), mengaktifkan kontrol checkbox `Clip` pada preview frame, dan mengganti placeholder toast Share dengan modal dialog aksesibel.

## 4. Daftar File yang Dibuat, Diubah, dan Dihapus
- **Dibuat**:
  - `apps/web/public/css/{reset,typography,layout,utilities}.css`
  - `apps/web/public/css/components/{scrollbars,icons,buttons,inputs,dropdowns,menus,tabs,tooltips,panels,checkboxes,color-picker}.css`
  - `apps/web/views/components/{button,icon-button,input,dropdown,tab,panel-section,checkbox,color-control,modal}.ejs`
  - `apps/web/views/partials/inspector/{position,dimensions,constraints,appearance,fill,page-background,stroke,effects,export,prototype}.ejs`
  - `apps/web/public/js/components/{button,dropdown,tabs,checkbox,colorPicker,panelSection,modal}.js`
  - `docs/stages/STAGE-02-DESIGN-SYSTEM.md`
- **Diubah**:
  - `apps/web/public/css/{tokens,editor}.css`
  - `apps/web/views/layouts/head.ejs`, `apps/web/views/pages/index.ejs`, `apps/web/views/components/context-menu.ejs`
  - `apps/web/views/partials/{svg-sprite,topbar,tool-rail,left-sidebar,bottom-toolbar,right-inspector}.ejs`
  - `apps/web/public/js/core/app.js`, `apps/web/public/js/components/{toolbar,sidebar,inspector,contextMenu,tooltip}.js`, `apps/web/public/js/editor/viewport.js`, `apps/web/routes/webRoutes.js`
  - `docs/{PROJECT,ROADMAP,ARCHITECTURE,DESIGN_SYSTEM,DEVELOPMENT_LOG,CHANGELOG,DECISIONS,TESTING}.md`
- **Dihapus**: Tidak ada.

## 5. Arsitektur & Keputusan Teknis Relevan
- **DEC-006**: Urutan cascade CSS ketat (`tokens` -> `reset` -> `typography` -> `layout` -> `components/*` -> `editor` -> `utilities`), penghapusan total atribut `style=` dan `on*=` di EJS (swatch & preset warna diatur lewat `colorPicker.js`), serta kontroler JS berbasis ARIA dan guard `dataset.initialized`.

## 6. Fitur Selesai vs Pending
- **Selesai**:
  - Seluruh sistem token desain, 17 stylesheet CSS modular, 11 komponen EJS + 10 sub-partial inspector, 7 controller JS komponen baru + pembaruan controller lama.
  - Navigasi keyboard penuh untuk tablist (`ArrowLeft`/`Right`/`Home`/`End`), dropdown & context menu (`ArrowUp`/`Down`/`Home`/`End`/`Escape`), checkbox (`Space`/`Enter`), modal (`Escape`/backdrop + focus restore), collapsible panel section, dan preset color swatch.
  - Preview checkbox `Clip` memengaruhi `overflow` frame kanvas secara langsung.
- **Pending (Stage 03–17)**:
  - Document Engine, Canvas Engine, Selection Engine, Drawing Tools, Text Engine, Undo/Redo, Full SQLite CRUD Persistence, File Management, Vector/Booleans, Components, Prototyping, dan Optimization.

## 7. Hasil Pengujian & Bukti Aktual
- **Automated Tests**:
  - `npm run build` & `npm run lint` (`node scripts/check-syntax.js`): **Lulus** — `Syntax verified for 39 JavaScript modules.`
  - `npm run db:migrate`: **Lulus** — `{"connected":true,"sqliteVersion":"3.54.1","appliedMigrations":1,"tableCount":3,"documentCount":0}`
  - Live HTTP Check (`http://localhost:3000`):
    - `GET /` -> `200` (`58508` bytes)
    - `GET /api/health` -> `200 ok` (`sqlite: 3.54.1`)
    - `GET /api/documents` -> `200` (`{"documents":[],"count":0}`)
    - `17` CSS stylesheets -> semua `200 OK`
    - `19` client JS modules -> semua `200 OK`
  - HTML Hygiene & ARIA Check (dari output HTML live `/`):
    - `Inline style= count: 0`
    - `Inline on*= count: 0`
    - `data-stage="STAGE-02"` hadir
    - Role ARIA terverifikasi: `tablist`, `tab`, `menu`, `menuitem`, `dialog`, `tree`, `treeitem`, `tooltip`, `status`
    - Simbol SVG `ico-close` terverifikasi hadir
  - Node ESM Unit Check (`eventBus.js`, `state.js`, `zoom.js`): **Lulus** — `{"busEventsFired":1,"initialTool":"move","nodeCount":14,"clampMin":0.1,"clampMax":4}`
- **Manual Tests**: Verifikasi respons server dan preview langsung pada port `3000`.
- **Pengujian yang Belum Dilakukan**: Otomasi klik & screenshot browser headless (`which playwright chromium chromium-browser google-chrome` tidak tersedia di kontainer).

## 8. Known Issues & Keterbatasan
- Belum ada headless browser untuk verifikasi regresi visual/klik DOM otomatis di dalam kontainer.
- Kontrol angka inspector (seperti X/Y/W/H/Radius) masih bersifat read-only sampai Document & Selection Engine (Stage 03–08) diimplementasikan.

## 9. Dampak terhadap Stage Sebelumnya
- Meningkatkan modularitas dan aksesibilitas antarmuka Stage 01 tanpa mengubah perilaku fitur Stage 01 maupun skema database Stage 00/00.5, sekaligus memperbaiki bug tombol collapse sidebar dan menghapus inline styles di inspector.

---

### Navigasi Terkait
- [Kembali ke FULL Project](../FULL/FULL-PROJECT.md)
- [Stage Sebelumnya: STAGE 01 — Figmi Editor UI](./STAGE-01-EDITOR-UI.md)
- [Stage Berikutnya (Planned): STAGE 03 — Document Engine](./STAGE-03-DOCUMENT-ENGINE.md)
