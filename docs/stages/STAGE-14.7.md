# STAGE 14.7 — HF FRAME UNIFIED SIDEBAR SEARCH

> **Status:** `Approved`  
> **Version target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Dependencies:** Stage 14 (`Approved`), Stage 14.1 (`Approved`), Stage 14.2 (`Ready for Review`), Stage 14.3–14.6 (`Implementation Complete — Manual Visual Verification Pending`)  
> **Stage berikutnya:** Stage 15 (`Planned — Not Started`)  
> **Automated Tests:** **`236/236` PASS** (`npm test`, `0` fail, `0` cancelled, `0` skipped, `35644.873998ms`, termasuk `4/4` `tests/stage14-7-sidebar-search.test.js`)  
> **Manual Browser Visual Inspection:** `PENDING` (`NO_HEADLESS_BROWSER` — Chromium/Playwright tidak tersedia di kontainer)

---

## 1. Stage Overview & Objectives

Stage 14.7 menggantikan filter pencarian halaman minimal (`[data-pages-search-*]` yang hanya menyaring nama halaman) di sidebar kiri **HF Frame** (`#left-sidebar-panel`) dengan fitur **Unified Sidebar Search** yang menyeluruh, cepat, dan aman di atas struktur UI3 Dark yang sudah ada.

Tujuan utama:
1. Mengaktifkan **Search Mode** penuh selebar panel sidebar kiri dari header `Pages`, menggantikan tampilan sementara daftar `Pages` dan pohon `Layers` tanpa merusak atau menghapus state editor, hierarki layer, maupun riwayat dokumen.
2. Menghubungkan ikon **Settings** (`#ico-settings`) di samping input pencarian sebagai pemicu menu **Find Options & Category Filter** (*Find mode only*, tanpa Replace): opsi aktif **`Find`**, 8 kategori filter berurutan (`All`, `Text`, `Frame / Group`, `Component`, `Instance`, `Image`, `Shape`, `Other`), serta opsi **`Match case`** dan **`Whole words`** bergaya UI3 dark-neutral, lengkap dengan chip filter aktif yang dapat dihapus satu per satu (`[Text ×]`, `[Match case ×]`, `[Whole words ×]`).
3. Menjangkau seluruh konten dokumen HF Frame aktif di semua halaman—Pages, Layers & nested children, isi teks & nama layer Text, Frame/Group, Component, Instance, Image, Shape, dan Other—secara case-insensitive default ataupun peka huruf besar/kecil (`Match case`) dan batas kata utuh (`Whole words`), tanpa duplikasi, dan tanpa memicu mutasi dokumen atau autosave.
4. Menyediakan navigasi hasil klik yang otomatis berpindah ke halaman tujuan, membuka seluruh parent yang terlipat, memilih objek di editor, serta menyinkronkan Layers Panel dan kamera Canvas.

---

## 2. Arsitektur Search & Scope

### A. Pure Search Engine (`packages/editor-core/src/search/sidebarSearch.js`)
Diekspor ulang dari `packages/editor-core/src/index.js`, beroperasi secara **read-only** murni terhadap `documentEngine` dan `documentId`:
- **`SIDEBAR_SEARCH_FILTERS`**: Daftar terurut konstan 8 kategori dengan `id`, `label`, `icon` (ID sprite monoline SVG), dan `description`.
- **`normalizeSidebarSearchFilter(filter)` / `getSidebarSearchFilterMeta(filter)`**: Normalisasi aman dengan fallback ke `'all'`.
- **Ekstraktor Metadata Non-Destruktif**:
  - `extractNodeTextContent(node)`: membaca `node.text.characters` secara aman.
  - `hasImageFill(node)` & `extractImageSearchMeta(node)`: mendeteksi `IMAGE` fill aktif serta mengumpulkan metadata teks relevan (`fileName`, `name`, `assetId`, `mimeType`, dan URL non-`data:image/`) tanpa mengindeks blob `data:image/` mentah.
  - `getShapeSearchInfo(node)`: mengklasifikasikan bentuk aktual (`Rectangle`, `Ellipse`, `Line`, `Arrow`, `Curve`, `Vector`).
  - `classifySearchNode(node, extra)`: memetakan node aktual Document Engine secara deterministik ke salah satu dari 7 kategori node: `text`, `frame_group`, `component`, `instance`, `image`, `shape`, atau `other` (termasuk `SECTION` dan tipe node lain).
- **`searchDocumentContent({ documentEngine, documentId, query, filter, matchCase, wholeWords, limit })`**:
  - Menelusuri seluruh halaman pada dokumen aktif (bukan hanya halaman aktif).
  - Mendukung opsi **`matchCase`** (pencocokan peka huruf besar/kecil, sekaligus mencegah keyword sintetis huruf kecil menembus filter) dan **`wholeWords`** (pencocokan batas kata utuh berbasis Unicode lookbehind/lookahead `(?<![\p{L}\p{N}_])...(?![\p{L}\p{N}_])`).
  - Untuk filter `'all'`, mencari **Pages** sekaligus **Layers/Nodes** across pages, dan menggabungkannya tanpa hasil duplikat per `(kind, pageId, nodeId)` atau mengabaikan hierarki.
  - Untuk node dengan `IMAGE` fill yang juga berjenis shape/frame/vector/component, pencarian filter `'image'` tetap menemukan node tersebut melalui deteksi `hasImageFill(node)`.
  - Setiap hasil menyertakan: `kind` (`'page' | 'node'`), `id`, `pageId`, `pageName`, `nodeId`, `nodeType`, `category`, `typeLabel`, `name`, `hierarchyPath`, `contextLabel`, `matchedField`, `matchedSnippet`, dan `icon`.
  - Tidak pernah memanggil mutator Document Engine ataupun mengubah `revision`.

### B. Client Search Controller (`apps/web/public/js/components/sidebarSearch.js`)
Diinisialisasi oleh `pagesPanel.js` (`initPagesPanel`) dengan dependensi `searchOps` yang disuntikkan dari `sidebar.js` (mempertahankan pola DI tanpa impor `/packages/...` langsung di modul panel agar ramah ESM test runner Node.js & browser):
- **Aktivasi Search Mode**:
  - Klik ikon Search (`[data-action="toggle-page-search"]`) mengaktifkan `isSearchMode = true` pada `.sidebar-pages-section`, `.sidebar-file-body`, dan header.
  - Ikon Search berubah menjadi `#ico-settings` (**aktif & interaktif** sebagai pemicu menu `#sidebar-search-filter-menu` dengan `aria-haspopup="menu"`, `aria-expanded`, sorotan biru lembut saat menu terbuka, dan cincin fokus UI3).
  - Tombol `+` berubah menjadi ikon `#ico-close` (`X`, `aria-label="Close search"`).
  - Konten `Pages` (`[data-pages-section-body]`) dan `Layers` (`[data-layers-section]`) disembunyikan memakai atribut `hidden` tanpa menghapus DOM/state (`expandedIds`, `selectionEngine`, dsb.).
  - Input pencarian (`#sidebar-search-input`, `placeholder="Find..."`) tampil membentang selebar penuh area header panel sidebar dan langsung mendapat fokus.
- **Penonaktifan (`X` / Escape pada input kosong)**:
  - Mengembalikan tampilan `Pages` dan `Layers`, mengembalikan ikon Search & tombol `+`, mereset filter ke `all` serta `matchCase`/`wholeWords` ke `false`, menyembunyikan chip & menu, memulihkan fungsi normal `+` untuk membuat halaman baru, dan fokus ke tombol Search.
- **Active Filter & Options Chips (`[data-sidebar-search-chips]`)**:
  - Tersembunyi secara bersih saat semua kriteria default (`filter === 'all' && !matchCase && !wholeWords`).
  - Saat kategori non-`All`, `Match case`, dan/atau `Whole words` aktif, chip ringkas muncul tepat di bawah bar pencarian (`[Text ×]`, `[Match case ×]`, `[Whole words ×]`); klik `×` pada chip langsung mereset opsi tersebut dan memperbarui hasil pencarian tanpa autosave.
- **Search Behavior & Event System**:
  - Pencarian live berjalan otomatis saat mengetik tanpa perlu menekan `Enter`, dengan debounce `120ms`.
  - Pencarian kosong menampilkan initial clean state; hasil kosong menampilkan empty state informatif sesuai filter/opsi aktif.
  - Mendengarkan `layer:structure-changed`, `layer:renamed`, `layer:updated`, `node:text-changed`, `page:changed`, `page:renamed`, dan `history:applied` untuk menyegarkan hasil saat Search Mode sedang terbuka tanpa menyentuh dokumen maupun autosave (`historyManager` & `autosave` tetap nol mutasi).
  - Semua teks dinamis (nama node, teks dokumen, path hierarki, snippet, badge kategori, termasuk payload berisi tag HTML seperti `<img src=x onerror=alert(1)>`) dirender murni via `.textContent` dan `document.createElement` / `createElementNS`.

### C. Settings Find Options & Category Filter Menu (Find Mode Only)
- Dipicu langsung dari tombol `#ico-settings` (`[data-action="toggle-page-search"]` saat Search Mode aktif; baris toolbar `[⊞ All ⌄]` terpisah ditiadakan agar cocok dengan referensi UI3), memakai gaya UI3 dark-neutral, kolom centang kiri (`#ico-check` melalui `.menu-item-check--left`), serta ikon monoline SVG sprite:
  - Bagian mode: `✓ Find` (tanpa item/kontrol **Replace**).
  - Separator + 8 kategori filter:
    1. `All` (`#ico-filter-all`, default aktif dengan `#ico-check` di kiri)
    2. `Text` (`#ico-text`)
    3. `Frame / Group` (`#ico-frame`)
    4. `Component` (`#ico-component`)
    5. `Instance` (`#ico-instance`)
    6. `Image` (`#ico-image`)
    7. `Shape` (`#ico-shape-filter` — lingkaran & persegi tumpang tindih)
    8. `Other` (`#ico-other` — tiga titik horizontal)
  - Separator + 2 toggle opsi (`role="menuitemcheckbox"`):
    - `Match case`
    - `Whole words`
- Posisi dihitung ulang melalui `positionFloatingOverlay(searchToggleBtn, filterMenuEl)` agar tetap berada di dalam batas viewport; memilih filter/opsi langsung menjalankan ulang pencarian dan menutup menu otomatis; klik di luar (`pointerdown`), `Escape` (dengan `stopPropagation()`), atau navigasi keyboard (`ArrowDown`/`ArrowUp`/`Home`/`End`/`Tab`) didukung penuh.

### D. Mekanisme Navigasi Hasil & Sinkronisasi Editor
Saat sebuah hasil pencarian diklik (atau diaktifkan via keyboard):
1. Jika target berada di halaman berbeda, `commitPendingEditorSessions()` dijalankan bila perlu lalu halaman aktif dialihkan via `documentEngine.setActivePage(docId, target.pageId)` dan event `page:changed` dipancarkan (`setPageDirty(false)` sehingga pergantian halaman & pemilihan hasil pencarian tidak memicu revisi/autosave yang tidak semestinya).
2. Jika target adalah **node/layer**:
   - `layersApi.revealLayer(target.nodeId, { expandAncestors: true, scroll: true })` menambahkan seluruh ID parent ancestor (`getAncestorIds`) ke `state.expandedIds`, me-render ulang tree Layers, menjaga visibilitas baris target, dan menggulir baris ke dalam viewport panel.
   - Jika node dapat dipilih (tidak hidden/locked secara efektif), `state.selectionEngine.select(docId, target.pageId, target.nodeId)` memilih objek di editor. Jika node locked/hidden, pemilihan tidak memaksa membuka kunci/menampilkan objek dan toast non-mutasi (`Layer is locked or hidden`) ditampilkan.
   - Event `search:navigate` dipancarkan dan ditangani oleh `apps/web/public/js/editor/viewport.js` melalui helper terpadu `navigateViewportToTarget()` (dipakai bersama `component:navigate`) untuk memusatkan kamera Canvas (`camera.x`, `camera.y`) ke bounding box objek dan meminta render ulang Canvas + overlay seleksi.

---

## 3. UI & Keamanan (CSP / XSS / Scope)

- **Template & CSS (`left-sidebar.ejs`, `svg-sprite.ejs`, `editor.css`)**:
  - Nol inline `style=` maupun `on*=` di seluruh template EJS (`52/52` file bersih, diverifikasi).
  - Memperbarui `#ico-settings`, `#ico-filter-all`, `#ico-shape-filter`, dan `#ico-other` pada `svg-sprite.ejs` agar konsisten dengan ikon monoline referensi UI3.
  - Gaya UI3 dark-neutral konsisten dengan token `--hf-fig-*`, aturan `[hidden] { display: none; }` eksplisit pada panel/input/menu/chips, indikator aktif/fokus biru lembut pada tombol Settings, dan chip filter aktif yang dapat ditutup.
- **Batasan Scope Tetap Terjaga**:
  - Product Filter Stage 14.6, workspace `/files`, branding HF Studio / HF Frame, skema DB SQLite (`0000`–`0003`), responsive redesign, fitur Replace, maupun Stage 15 tidak disentuh.

---

## 4. Modified & Created Files

| File | Peran |
| :--- | :--- |
| `packages/editor-core/src/search/sidebarSearch.js` *(baru)* | Engine pencarian lintas halaman & semua kategori node secara read-only (termasuk `matchCase` & `wholeWords`) |
| `packages/editor-core/src/index.js` | Re-export API `sidebarSearch.js` |
| `apps/web/views/partials/svg-sprite.ejs` | Ikon monoline `#ico-settings`, `#ico-filter-all`, `#ico-shape-filter`, `#ico-other` |
| `apps/web/views/partials/left-sidebar.ejs` | Header Search Mode full-width, tombol Settings sebagai trigger menu + `X`, kontainer chip filter aktif, menu Find-only (8 kategori + `Match case` + `Whole words`), area hasil Search, target hide/restore Pages & Layers |
| `apps/web/public/css/editor.css` | Styling UI3 Dark Search Mode header, input selebar panel, state tombol Settings aktif/fokus, menu kolom centang kiri, chip filter aktif, empty states, & result rows |
| `apps/web/public/js/components/sidebarSearch.js` *(baru)* | Controller Search Mode, debounce, menu Find-only (`Match case` & `Whole words`), chip aktif yang dapat dihapus, safe `.textContent` rendering, live event sync, & navigasi hasil |
| `apps/web/public/js/components/layersPanel.js` | Penambahan `revealLayer(id, { expandAncestors, scroll })` untuk expand ancestor & scroll sinkronisasi Layers |
| `apps/web/public/js/components/pagesPanel.js` | Integrasi controller `initSidebarSearch`, toggle `+` ↔ `X`, penghapusan filter halaman minimal lama |
| `apps/web/public/js/components/sidebar.js` | Injeksi `searchOps` dari `@hf-fig/editor-core` ke `initPagesPanel` tanpa menambah impor relatif |
| `apps/web/public/js/editor/viewport.js` | Ekstraksi helper `navigateViewportToTarget()` untuk `component:navigate` dan `search:navigate` |
| `tests/stage14-7-sidebar-search.test.js` *(baru)* | 4 suite pengujian komprehensif seluruh 17 kriteria verifikasi Stage 14.7 |

---

## 5. Verification Results

### Automated Tests, Build, Lint, CSP & Database

| Pemeriksaan | Hasil Aktual | Status |
| :--- | :--- | :---: |
| `node --test tests/stage14-7-sidebar-search.test.js` | **`4/4` passed**, `0` fail (`2454.672021ms`) — mencakup kontrak EJS/SVG/CSS/CSP (nol Replace & nol toolbar terpisah), `searchDocumentContent` across 8 filter + `Match case` + `Whole words` & all pages/nested/text/component/instance/image/shape/other + zero mutation, integrasi penuh `initPagesPanel`/`initLayersPanel`/`initSidebarSearch`/`initAutosave` + toggle Settings menu + chip aktif + XSS safety + cross-page collapsed-ancestor navigation + locked non-mutation, serta SSR HTTP `/editor` | `PASS` |
| `npm test` (full regression suite) | **`236/236` passed**, `0` fail, `0` cancelled, `0` skipped (`35529.949028ms`) — seluruh test Stage 00–14.7 lulus tanpa regresi | `PASS` |
| `compile_applet` | `Build succeeded - the applet is compiled` | `PASS` |
| `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 188 JavaScript modules.` | `PASS` |
| `npm run db:check` | `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `jsonChecks invalidCount: 0`) | `PASS` |
| `npx drizzle-kit check` | `Everything's fine` | `PASS` |
| Inline CSP Audit (`apps/web/views/**/*.ejs`) | `52` file EJS diperiksa: `inlineStyle: 0`, `inlineOn: 0` | `PASS` |

### Live HTTP Checks (Port `3000`)

| Endpoint | HTTP Status | Header / Catatan | Status |
| :--- | :---: | :--- | :---: |
| `GET /api/health` | `200` | `csp=true` | `PASS` |
| `GET /` & `GET /login` | `200` | `cc=no-store`, `csp=true` | `PASS` |
| `GET /files`, `/files/frame/`, `/files/frame/:uuid` *(unauth)* | `302` | Redirect aman `/login?next=...#`, `cc=no-store`, `csp=true` | `PASS` |
| `GET /packages/editor-core/src/search/sidebarSearch.js` | `200` | `cc=public, max-age=0`, `csp=true` | `PASS` |
| `GET /static/js/components/sidebarSearch.js` | `200` | `cc=public, max-age=0`, `csp=true` | `PASS` |

---

## 6. Known Limitations & Manual Visual Verification

Keterbatasan yang masih ada:
1. **Browser Visual Inspection Belum Otomatis (`NO_HEADLESS_BROWSER`)**: Chromium/Playwright tidak tersedia di lingkungan kontainer sehingga peninjauan tampilan visual nyata di browser masih menunggu verifikasi manual pemilik proyek.
2. **Mode Find-Only (Tanpa Replace)**: Sesuai batasan scope Stage 14.7, menu Settings hanya menyediakan mode `Find`, 8 filter kategori, `Match case`, dan `Whole words` tanpa fitur `Replace`.
3. **Preview Konten Teks Panjang**: Cuplikan hasil teks dipotong rapi pada UI panel; pemilihan hasil membuka halaman & memilih node untuk diinspeksi/disunting langsung di editor.

Checklist verifikasi visual manual pada editor **HF Frame**:
- [ ] Ikon Search pada header `Pages` membuka Search Mode selebar panel kiri; ikon Search berganti menjadi ikon Settings (`#ico-settings`) aktif sebagai trigger menu filter, dan `+` berganti menjadi `X` tanpa baris toolbar `[All v]` terpisah.
- [ ] Saat Search Mode aktif, `Pages` dan `Layers` tersembunyi bersih tanpa merusak struktur/lebar sidebar; klik `X` memulihkan tampilan normal serta fungsi `+` untuk menambah halaman.
- [ ] Menu Settings menampilkan `✓ Find` (tanpa Replace), 8 kategori berurutan (`All`, `Text`, `Frame / Group`, `Component`, `Instance`, `Image`, `Shape`, `Other`) dengan centang kiri `#ico-check`, plus `Match case` dan `Whole words`; chip aktif muncul hanya saat opsi non-default dipilih dan dapat ditutup dengan `×`.
- [ ] Pencarian menemukan halaman lain, nested layer, teks node, component, instance, image, shape, dan section/other secara live (termasuk `Match case` & `Whole words`) tanpa menekan Enter dan tanpa mengubah indikator Dirty/Autosave.
- [ ] Klik hasil menavigasi ke halaman tujuan, membuka parent terlipat di Layers, memilih layer, dan memusatkan objek pada viewport Canvas.

---

## 7. Acceptance & Final Status

- **Stage 14 & 14.1:** `Approved`
- **Stage 14.2:** `Ready for Review`
- **Stage 14.3 – 14.6:** `Implementation Complete — Manual Visual Verification Pending`
- **Stage 14.7:** **`Stage 14.7 — Implementation Complete — Manual Visual Verification Pending`** *(bukan `Approved` sebelum pemeriksaan visual pemilik proyek)*
- **Stage 15 — Prototyping:** `Planned — Not Started`
