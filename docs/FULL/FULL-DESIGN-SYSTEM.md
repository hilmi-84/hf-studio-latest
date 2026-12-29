# HF Fig — FULL Design System (Cumulative Record)

Dokumen ini merupakan spesifikasi lengkap sistem desain **HF Studio** / **HF Frame** (sebelumnya **HF Fig** / **Figmi**) yang diformalisasi pada Stage 02 (`Approved`), diperluas hingga Stage 10.11 (`Approved`: halaman landing publik terisolasi `apps/web/public/css/landing.css`, prefix `.lp-*`, token UI3 Dark `--hf-fig-*`, breakpoints `1120px`/`960px`/`768px`/`560px`, `prefers-reduced-motion`). **Stage 11 — Database & Persistence Extensions (+ 11.1 Audit & 11.2 Baseline Acceptance, `package.json: 0.12.0`, `Approved`) tidak mengubah token CSS, komponen UI, maupun layout visual.** *(Catatan sinkronisasi Stage 18 & 18.5 — `Implementation Complete — Manual Visual Verification Pending`: ditambahkan `apps/web/public/css/developer-mode.css`, partial `partials/inspector/developer.ejs`, serta komponen dropdown UI3 reusable `components/custom-dropdown.ejs` + `initCustomDropdowns` di `dropdown.js` untuk Preview & menu section `Inspect`/`Code`/`Tokens`/`Assets`/`Export`; Developer inspector menggunakan resizer & lebar sinkron dengan **Frame Mode** [`workspaceLayout.js`], mode `Design` diganti nama menjadi `Frame`, dan topbar editor dibersihkan dari badge `Draft`, suffix `r(n)`, label `SQLite`, hint shortcut kanvas, tombol `Import` terpisah, serta teks `Files` terpisah sambil menampilkan versi dinamis `HF Frame v0.15.0`. Catatan sinkronisasi Stage 18.6 — `Implementation Partially Complete — Runtime Migration Pending`: ditambahkan UI3 dark **Image Crop Overlay** di `editor.css` & `imageCropOverlay.js` [scrim gelap, ghost image, grid rule-of-thirds, 8 handle, floating preset/action toolbar], tombol `"Crop image"` di `partials/inspector/fill.ejs`, serta penyempurnaan topbar `[HF Frame dropdown] [Undo] [Redo] | [Title] [Saved] [HF Frame v0.16.0]` tanpa `· Drafts` dan `.topbar-center` dengan breakpoint responsif `1120px`–`480px`.)*

---

## 1. Basis Visual & Identitas Merek
Mengikuti estetika **Figma UI3 Dark Mode** berdasarkan referensi visual pengguna (`public/assets/aistudio/image_2b3e1b7d.png` & referensi collapse/bottom toolbar `public/assets/aistudio/image_20023e48.png`) dengan kepadatan panel presisi untuk editor grafis desktop. Pada Stage 03, ikon brand topbar (`20×20px`), favicon, dan `og:image` memakai logo emblem gradien `"F"` **HF Fig** (`public/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` disajikan via `/assets/aistudio/...`) bersama label `HF Fig`. Pada **Full Technical Rebranding**, seluruh prefix token CSS (`--hf-fig-*`) dan kelas komponen (`.hf-fig-*`) dimigrasikan penuh dari legacy `--figmi-*`/`.figmi-*`.

---

## 2. Token Desain Terpusat (`apps/web/public/css/tokens.css`)

### A. Warna Permukaan & Aksen
- **Surface Hierarchy**:
  - `--hf-fig-bg-app` / `--hf-fig-bg-rail`: `#1e1e1e`
  - `--hf-fig-bg-panel` / `--hf-fig-bg-toolbar`: `#2c2c2c`
  - `--hf-fig-bg-elevated`: `#333333`
  - `--hf-fig-bg-hover`: `#383838`
  - `--hf-fig-bg-active`: `#404040`
  - `--hf-fig-bg-active-row`: `#3c3c3c`
  - `--hf-fig-bg-selected`: `rgba(13, 153, 255, 0.16)`
  - `--hf-fig-bg-input`: `#232323`
  - `--hf-fig-bg-canvas`: `#3a3a3a`
  - `--hf-fig-bg-menu`: `#252525`
  - `--hf-fig-bg-tooltip`: `#141414`
  - `--hf-fig-bg-backdrop`: `rgba(0, 0, 0, 0.55)`
- **Accent & Semantic**:
  - `--hf-fig-accent`: `#0d99ff` (`-hover`: `#0b87e3`, `-active`: `#0976c7`, `-subtle`: `rgba(13, 153, 255, 0.16)`)
  - `--hf-fig-selection-frame`: `#0d99ff`
  - `--hf-fig-component-purple`: `#9747ff`
  - `--hf-fig-success`: `#14ae5c`, `--hf-fig-warning`: `#ffcd29`, `--hf-fig-error` / `--hf-fig-danger`: `#f24822` (`-hover`: `#d93b18`)
- **Text Hierarchy**:
  - `--hf-fig-text-primary`: `#ffffff`, `--hf-fig-text-default`: `#e6e6e6`, `--hf-fig-text-secondary`: `#b3b3b3`, `--hf-fig-text-muted`: `#808080`, `--hf-fig-text-disabled`: `#5c5c5c`, `--hf-fig-text-on-accent`: `#ffffff`
- **Borders & Focus**:
  - `--hf-fig-border-width`: `1px`, `--hf-fig-border-subtle`: `rgba(255, 255, 255, 0.08)`, `--hf-fig-border-default`: `rgba(255, 255, 255, 0.12)`, `--hf-fig-border-strong`: `rgba(255, 255, 255, 0.2)`, `--hf-fig-border-focus`: `#0d99ff`, `--hf-fig-focus-ring`: `0 0 0 2px rgba(13, 153, 255, 0.45)`

### B. Tipografi, Spasi, Ukuran & Elevation
- **Fonts**: `--hf-fig-font-display` (`Plus Jakarta Sans`), `--hf-fig-font-body` (`DM Sans`), `--hf-fig-font-mono` (`JetBrains Mono`, `tabular-nums`).
- **Type Scale**: `--hf-fig-text-2xs` (`9px`), `xs` (`10px`), `sm` (`11px`), `md` (`12px`), `lg` (`14px`).
- **Spacing**: `--hf-fig-space-0` (`0px`), `05` (`2px`), `1` (`4px`), `15` (`6px`), `2` (`8px`), `25` (`10px`), `3` (`12px`), `4` (`16px`), `5` (`20px`), `6` (`24px`).
- **Layout Dimensions**: `--hf-fig-topbar-height` (`40px`), `--hf-fig-rail-width` (`56px` desktop / `44px` compact), `--hf-fig-sidebar-width` (`240px` default, resizable `180–420px`), `--hf-fig-inspector-width` (`244px` default, resizable `200–420px`), `--hf-fig-ruler-size` (`18px`).
- **Controls & Icons**: Kontrol `24px`/`28px`/`32px`/`34px`/`26px`; Ikon `10px` (`xs`), `12px` (`sm`), `15px` (`md`), `18px` (`lg`). SVG sprite tambahan: `#ico-eye-off`, `#ico-unlock` (Stage 06), `#ico-check` (Workspace Improvement).
- **Radii & Shadows**: `3px`, `5px`, `7px`, `10px`, `9999px`; `--hf-fig-shadow-sm`, `--hf-fig-shadow-float`, `--hf-fig-shadow-menu`.
- **Z-Index Scale**: `canvas (1)` -> `rulers (8)` -> `selection (10)` -> `panels (15)` -> `rail (20)` -> `toolbar (25)` -> `topbar (30)` -> `dropdown (60)` -> `context-menu (90)` -> `toast (95)` -> `tooltip (100)` -> `modal (120)`.

---

## 3. Arsitektur CSS 17 File & Responsivitas
Dimuat melalui `apps/web/views/layouts/head.ejs`:
1. `tokens.css`
2. `reset.css` (reset elemen + `:focus-visible`)
3. `typography.css`
4. `layout.css` (shell grid + `.is-workspace-collapsed`, `.is-right-narrow-hidden`, `.panel-resizer` `5px` hit zone / `#0d99ff` hover/focus/active bar / `col-resize` / `.is-resizing` viewport `pointer-events: none` + breakpoint `<=1120px`, `<=900px`, `<=740px`)
5. `components/scrollbars.css`, `icons.css`, `buttons.css`, `inputs.css` (horizontal `.prop-scrub-x`, `.dark-select`, `.prop-segmented`, `.text-prop-stack`, virtual scrub cursor `.hf-fig-scrub-cursor`), `dropdowns.css`, `menus.css` (`.menu-item-danger`), `tabs.css`, `tooltips.css`, `panels.css`, `checkboxes.css`, `color-picker.css`
6. `editor.css` (HTML Canvas `.hf-canvas-surface`, `[data-active-tool='text']`, `.text-editor-overlay`/`.text-editor-input`, dynamic ruler `.ruler-tick` & `.canvas-ruler-corner`, layer tree `depth 0..12` / drag / rename / `.is-selected` / `.is-primary-selected` / `.is-ancestor-hidden` / `.is-ancestor-locked`, Stage 05 selection overlay 8 handles + rotate handle/stem + endpoint handles + marquee box, `.workspace-toggle-btn`, `.tool-split-group`/`.tool-split-main`/`.tool-split-chevron`, `.toolbar-group-menu`/`.toolbar-menu-item`/`.toolbar-item-check`, constraints widget, modal)
7. `utilities.css` (`.flex-1`, `.w-compact`, `.sr-only`)

---

## 4. Pustaka Komponen EJS & Controller JS

### Komponen EJS (`apps/web/views/components/` & `partials/inspector/`)
| Komponen | Kegunaan Utama |
| :--- | :--- |
| `button.ejs` | Tombol varian (`primary`, `secondary`, `ghost`, `danger`), tag opsional, state disabled |
| `icon-button.ejs` | Tombol ikon rail, topbar, dan floating bottom toolbar (`aria-pressed`, shortcut tooltip) |
| `input.ejs` | Field angka/teks inspector dengan prefix/suffix serta scrubbable horizontal handles |
| `dropdown.ejs` | Menu dropdown aksesibel (`main-menu`, `zoom-menu`) dengan separator & shortcut label |
| `tab.ejs` | Segmented tablist ARIA (`sidebar`, `inspector`) |
| `panel-section.ejs` | Section panel inspector dengan mode collapsible dan tag status |
| `checkbox.ejs` | Checkbox kustom dengan ikon centang SVG (`Clip`) |
| `color-control.ejs` | Swatch warna + native color picker + hex text input + preset swatch dots (`Mixed`/`None`) |
| `modal.ejs` | Backdrop & dialog modal aksesibel (`role="dialog"`, `#ico-close`) |
| `context-menu.ejs` | Menu klik kanan kanvas & layer (`role="menu"`, `menuitem`, `separator`) |
| `tooltip.ejs` | Floating tooltip + status toast (`aria-live="polite"`) |
| `bottom-toolbar-overflow.ejs` | Menu overflow root-level (`position: fixed`, terbuka ke atas) di luar `<main>` |
| `bottom-toolbar-group-menu.ejs` | Menu dropdown grup split-button root-level (`position: fixed`, terbuka ke atas, `#ico-check`) di luar `<main>` |
| `scrub-cursor.ejs` | Virtual `ew-resize` SVG cursor (`24×24`, `position: fixed`, `pointer-events: none !important`) |
| `inspector/{typography,text-format}.ejs` | Seksi Typography & Text Format (plus `autoResize` di `dimensions.ejs` & `fillOpacity` di `fill.ejs`) |

### Controller JavaScript Reusable (`apps/web/public/js/`)
- `core/workspaceLayout.js` (unified collapse + independent panel resizers + `localStorage` `hf-fig.workspace.panels`).
- `editor/textEditor.js` (DI `textOps` inline DOM text editor selaras zoom/pan/rotasi & Escape policy).
- `components/{button,dropdown,tabs,checkbox,colorPicker,panelSection,modal,tooltip,contextMenu,layersPanel,bottomToolbar,toolbar,sidebar,inspector}.js`.
- Seluruh controller menerapkan guard `dataset.initialized === 'true'` agar aman dari inisialisasi ganda dan menggunakan DOM attributes (`data-*` dan `aria-*`) tanpa inline handler atau inline style pada EJS.
