# STAGE 06.5 — Workspace Panel System & Bottom Toolbar Improvement

- **Produk**: **HF Fig** *(sebelumnya Figmi)*
- **Versi**: `[0.7.2]`
- **Tanggal**: `2026-12-27`
- **Status**: **`Ready for Review`** *(Pekerjaan pra-Stage 07 — **Stage 07 — Shapes & Drawing Tools BELUM dimulai**)*
- **Stage Terakhir yang Disetujui**: Stage 00–06 (`Approved`)
- **Keputusan Arsitektural Terkait**: `DEC-013` (menjaga penuh `DEC-010` revised, `DEC-011`, `DEC-012`)
- **Referensi Visual**: Screenshot pengguna (`public/assets/aistudio/image_20023e48.png`) — full-width collapsed canvas, tombol collapse di topbar, dan floating bottom toolbar split-button dengan dropdown ke atas beraksen `#0D99FF` + checkmark.

---

## 1. Tujuan & Ruang Lingkup
Penyempurnaan sistem panel workspace dan dropdown toolbar bawah sebelum memasuki Stage 07, tanpa membuat fitur drawing baru maupun mengubah skema database SQLite:
1. **Workspace Collapse System** — Satu toggle semantik utama di topbar (`data-action="toggle-workspace"`, shortcut `Ctrl/Cmd+\`) yang menyembunyikan left rail, left sidebar, kedua resizer, dan right inspector sekaligus sehingga kanvas mengisi 100% lebar horizontal tanpa ruang kosong.
2. **Independent Resizable Left & Right Panels** — Handle drag vertikal (`role="separator"`) terpisah untuk panel kiri dan kanan dengan persistensi `localStorage` independen (`hf-fig.workspace.panels`), clamping viewport yang menjaga `MIN_CANVAS_WIDTH = 320`, pointer lifecycle aman, dan dukungan keyboard.
3. **Bottom Toolbar Upward Group Dropdowns** — Pengelompokan fungsional dari **11 tool aktual HF Fig** (tanpa tool fiktif seperti `scale`/`pencil`) menjadi 6 grup (`TOOLBAR_GROUPS`) dengan 3 split button (`selection`, `containers`, `shapes`) yang membuka dropdown ke atas di root dokumen di luar container `overflow`.

---

## 2. Temuan Audit & Akar Masalah
1. **Collapse Tidak Menyeluruh**: Event lama `sidebar:toggle-collapse` hanya memberi class `.is-collapsed` pada `.hf-fig-sidebar`, meninggalkan `.hf-fig-tool-rail` (`56px`) dan `.hf-fig-inspector` (`244px`) tetap terlihat—padahal aturan CSS `.hf-fig-inspector.is-collapsed` sudah ada namun tidak pernah dipanggil oleh JavaScript.
2. **Tidak Ada Resizer Panel Independen**: Lebar sidebar kiri dan inspector kanan sebelumnya statis di CSS tanpa handle drag, persistensi ukuran, atau clamping dinamis saat viewport menyempit.
3. **Potensi Bentrokan Keyboard & Coercion `Number(null)`**:
   - Menekan `ArrowLeft`/`ArrowRight` saat handle `role="separator"` fokus berisiko memicu nudge seleksi di `keyboard.js`.
   - Pada pengembangan helper `clampPanelWidth()`, `Number(null)` terkoersi menjadi `0` lalu di-clamp ke batas minimum (`200`) alih-alih kembali ke fallback default (`244`); diperbaiki dengan menolak `null`, `undefined`, `boolean`, dan string kosong secara eksplisit.
4. **Bottom Toolbar Belum Berkelompok**: Seluruh 11 tool sebelumnya dirender datar tanpa split button/dropdown grup yang menghemat ruang toolbar bawah.
5. **Status Topbar Usang**: Pill status topbar masih menampilkan `Stage 04` dan diperbarui ke `Stage 06`.

---

## 3. Arsitektur & Kontrak Teknis

### A. Registry Grup Toolbar (`packages/shared/src/tools.js`)
- `EDITOR_TOOLS` (11 tool aktual) dan `EDITOR_TOOL_GROUPS` dipertahankan utuh tanpa perubahan.
- Ditambahkan dan diekspor dari `packages/shared/src/index.js`:
  - `TOOLBAR_GROUPS` (6 grup):
    - **`selection`** (`hasDropdown: true`): `move`, `hand`
    - **`containers`** (`hasDropdown: true`): `frame`, `section`
    - **`shapes`** (`hasDropdown: true`): `rectangle`, `ellipse`, `line`, `arrow`
    - **`pen`** (`hasDropdown: false`): `pen`
    - **`text`** (`hasDropdown: false`): `text`
    - **`comment`** (`hasDropdown: false`): `comment`
  - `getToolbarGroupForTool(toolId)`
  - `computeToolbarGroupOverflowSplit(groups, availableWidth)`

### B. Workspace Collapse & Resizable Panels (`apps/web/public/js/core/workspaceLayout.js`)
- **Konstanta**:
  - `WORKSPACE_PANEL_STORAGE_KEY = 'hf-fig.workspace.panels'`
  - `PANEL_LIMITS`: `left` default `240` (`180`–`420`), `right` default `244` (`200`–`420`), `minCanvasWidth: 320`, `desktopRailWidth: 56`, `compactRailWidth: 44`, `smallViewportBreakpoint: 740`.
- **Helper Murni**:
  - `clampPanelWidth(value, min, max, fallback)` — menolak `null`, `undefined`, `boolean`, string kosong, dan angka non-finite.
  - `loadWorkspacePanelWidths(storage)` & `saveWorkspacePanelWidths(storage, widths)` — toleran terhadap JSON rusak / storage tidak tersedia.
  - `computeEffectivePanelWidths({ leftWidth, rightWidth, viewportWidth, railWidth, collapsed })` — menjamin kanvas tetap >= `320px` tanpa menimpa preferensi pengguna tersimpan.
- **Controller DI `initWorkspacePanels({ state, bus, storage, onLayoutChange })`**:
  - Mengelola class terpadu `.is-workspace-collapsed` + `.is-collapsed` pada rail, sidebar, dan inspector, serta menyembunyikan kedua resizer.
  - Menjaga `aria-expanded`, `aria-label`, dan `data-tooltip` pada seluruh kontrol collapse.
  - Resize drag independen memakai `setPointerCapture`, `stopPropagation()`, rollback pada `pointercancel`/`lostpointercapture`/`window.blur`, dan double-click untuk reset ke lebar default.
  - Resize keyboard pada `role="separator"`: `ArrowLeft/Right` (`±16px`), `Shift+ArrowLeft/Right` (`±48px`), `Home`/`End` (min/max).
  - Menyelaraskan `transitionend` dan `window.resize`, lalu memancarkan `workspace:layout-changed`.

### C. Bottom Toolbar Split-Button & Upward Dropdown (`apps/web/public/js/components/bottomToolbar.js`)
- Controller DI `initBottomToolbar({ state, bus, toolsModule })` bebas impor `/packages/...` sehingga langsung dapat diuji di `node:test`.
- Split button: bagian utama (`.tool-split-main`) mengaktifkan tool grup aktif; tombol chevron (`.tool-split-chevron`) membuka/menutup menu dropdown ke atas `#bottom-toolbar-group-menu` (di-mount di root `index.ejs` di luar `<main>`).
- Saat tool dipilih dari dropdown, tombol utama grup memperbarui ikon, label, tooltip, shortcut, dan status aktif/preview secara otomatis.
- Menu root-level (`position: fixed`, clamped di atas trigger, scrollable bila tinggi terbatas) menampilkan `#ico-check` pada item aktif, tag `Preview` untuk placeholder, shortcut label, serta mendukung capture-phase `pointerdown` dismissal, `Escape` + pemulihan fokus ke chevron, `Tab`, `ArrowUp/Down`, `Home`, dan `End`.
- `toolbarEl` memanggil `stopPropagation()` pada `pointerdown` agar tidak memicu seleksi/drag di kanvas.

---

## 4. Daftar File Baru & File yang Diubah

### File Baru
- `apps/web/public/js/core/workspaceLayout.js`
- `apps/web/views/components/bottom-toolbar-group-menu.ejs`
- `tests/workspace-panels.test.js`
- `docs/stages/STAGE-06-5-WORKSPACE-PANEL-TOOLBAR.md`

### File yang Diubah
- `packages/shared/src/tools.js`, `packages/shared/src/index.js`
- `apps/web/public/js/core/{state,app,keyboard}.js`
- `apps/web/public/js/components/{sidebar,bottomToolbar,toolbar}.js`
- `apps/web/public/js/editor/viewport.js`
- `apps/web/routes/webRoutes.js`
- `apps/web/views/pages/index.ejs`
- `apps/web/views/partials/{bottom-toolbar,canvas-viewport,topbar,right-inspector,svg-sprite}.ejs`
- `apps/web/public/css/{layout,editor}.css`
- `tests/navigation-toolbar.test.js`

---

## 5. Preservasi Stage 00–06 & Database
- **Skema & Data SQLite**: Zero perubahan skema; `./storage/hf-fig.db` aktif dan `./storage/figmi.db` backup rollback tidak disentuh.
- **Integrasi Stage 04–06**: `viewport.js` mendengarkan `workspace:layout-changed` dan menjalankan `measureAndResize()` tanpa mereset kamera (`hasInitialFit` tetap `true`), menjaga posisi pan, zoom, dan seleksi aktif.
- **Aturan `DEC-010` revised, `DEC-011`, `DEC-012`**: Tidak ada perubahan pada Document Engine, Canvas Engine, Selection Engine, maupun Layers Panel.

---

## 6. Hasil Pengujian & Verifikasi (`2026-12-27`)
| Pemeriksaan | Hasil Aktual | Status |
| :--- | :--- | :--- |
| `npm test` (`node --test tests/*.test.js`) | `38/38` lulus, `0` gagal (`duration_ms 5111.775551`) | `PASS` |
| `compile_applet` | `Build succeeded - the applet is compiled` | `PASS` |
| `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 82 JavaScript modules.` | `PASS` |
| `npm run db:migrate` | `SQLite 3.54.1`, `appliedMigrations: 1`, `tableCount: 3`, `documentCount: 0` | `PASS` |
| `restart_dev_server` | Dev server aktif kembali di port `3000` | `PASS` |
| Live HTTP port `3000` | `16/16` endpoint `200 OK` (`/api/health` -> `stage: "STAGE-06"`, `INLINE_STYLE: false`, `INLINE_ON: false`, `HAS_TOGGLE_WS: true`, `HAS_RESIZER_L: true`, `HAS_RESIZER_R: true`, `HAS_GROUP_MENU: true`, `HAS_CHECK_ICO: true`) | `PASS` |
| Automated Headless Browser | Binary `playwright`/`chromium` tidak terinstal (`NO_HEADLESS_BROWSER`) | `NOT PERFORMED` |

---

## 7. Cakupan Pengujian Baru (`tests/workspace-panels.test.js` & `tests/navigation-toolbar.test.js`)
1. Persistensi independen `hf-fig.workspace.panels`, penolakan nilai rusak/`null`/`undefined`/di luar rentang, serta clamping viewport yang menjaga `MIN_CANVAS_WIDTH = 320`.
2. Collapse/expand menyeluruh (mempertahankan lebar tersimpan, kamera, dan seleksi), drag pointer, rollback `pointercancel`, resize keyboard, dan simulasi reload.
3. Konsistensi `TOOLBAR_GROUPS` (6 grup, tepat 11 tool aktual, tanpa tool fiktif) dan `computeToolbarGroupOverflowSplit()`.
4. Pengujian mock-DOM `initBottomToolbar()`: buka dropdown ke atas, pilih tool, sinkronisasi ikon/label tombol utama grup, `#ico-check`, `Escape` + pemulihan fokus, dan penutupan capture-phase `pointerdown`.
5. Regresi SSR `navigation-toolbar.test.js`: 6 grup toolbar, 3 chevron (`selection`, `containers`, `shapes`), `#bottom-toolbar-group-menu` & `#bottom-toolbar-overflow-menu` di luar `</main>`, toggle workspace, resizer kiri/kanan, `#ico-check`, dan serving modul statis.

---

## 8. Keterbatasan yang Tersisa
- Verifikasi visual dan interaksi browser otomatis belum dilakukan karena `NO_HEADLESS_BROWSER` di lingkungan kontainer; pengujian visual akhir perlu ditinjau manual oleh pengguna pada live preview.
- `toolbar` hanya mengelompokkan 11 tool HF Fig aktual (tidak menambahkan `Scale` atau `Pencil` yang belum ada di produk).
- Fungsionalitas pembuatan shape/drawing tools tetap `Planned` untuk **Stage 07**.

---

## 9. Simplifikasi Kontrol Collapse (`[0.7.2]`, `2026-12-27`)
- **Audit 3 Tombol Collapse Sebelumnya**:
  1. **Top Bar** (`apps/web/views/partials/topbar.ejs`, `data-action="toggle-workspace"`): **DIPERTAHANKAN** sebagai **satu-satunya** tombol utama Collapse/Expand Workspace (tetap terlihat saat panel tertutup maupun terbuka di desktop, tablet, dan responsive layout).
  2. **Left Sidebar Header** (`apps/web/views/partials/left-sidebar.ejs`, `data-action="toggle-sidebar"` pada 3 tab: `File`, `Agent`, `HTML to Design`): **DIHAPUS**.
  3. **Left Tool Rail Footer** (`apps/web/views/partials/tool-rail.ejs`, `.left-nav-footer` + `data-action="toggle-sidebar"`): **DIHAPUS**.
- **Penyempurnaan Kontrol Utama**:
  - Satu state tunggal: `state.workspaceCollapsed` (`sidebarCollapsed` redundan dihapus dari `state.js`, `sidebar.js`, `workspaceLayout.js`).
  - Listener redundan `sidebar:toggle-collapse`, `collapseButtons`, dan cabang `action === 'toggle-sidebar'` di `toolbar.js` dihapus; `.left-nav-footer` tak terpakai dihapus dari `editor.css`.
  - Aksesibilitas & feedback visual ditingkatkan: `aria-controls="left-nav-panel left-sidebar-panel right-inspector-panel"` (dengan `id` eksplisit di tiap panel), `aria-expanded` sinkron, ikon `#ico-sidebar` ↔ `#ico-sidebar-expand` (baru di `svg-sprite.ejs`), `aria-label` & `data-tooltip` berubah live (`Collapse workspace` ↔ `Expand workspace`), ditambah event `tooltip:refresh` di `tooltip.js` (`initTooltips({ bus })`).
  - Catatan: Item menu dropdown brand `Toggle workspace panels (Ctrl+\)` dipertahankan sebagai entri perintah keyboard di main menu, bukan tombol collapse tambahan di UI workspace.
- **Verifikasi Terbaru (`[0.7.2]`)**:
  - `npm test`: `38/38` lulus (`0` gagal, `duration_ms 1590.69`).
  - `compile_applet` & `lint_applet`: `PASS` (`82` modul JS terverifikasi).
  - Live HTTP port `3000`: `rootStatus: 200`, `healthStatus: "ok"`, `toggleWorkspaceCount: 1`, `toggleSidebarCount: 0`, `hasExpandIcon: true`, `hasAriaControls: true`, `hasResizerLeft: true`, `hasResizerRight: true`, `hasInlineStyle: false`, `hasInlineHandler: false`, `hasLeftNavFooter: false`.

---

## 10. Status Akhir
**`WORKSPACE COLLAPSE SIMPLIFICATION — READY FOR REVIEW`**  
Menunggu peninjauan dan persetujuan eksplisit pengguna sebelum memulai **Stage 07 — Shapes & Drawing Tools**.
