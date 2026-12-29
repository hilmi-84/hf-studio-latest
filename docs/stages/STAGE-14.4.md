# STAGE 14.4 — UNIFIED MULTI-PRODUCT FILES WORKSPACE

> **Status:** `Approved`  
> **Version target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Dependencies:** Stage 14 (`Approved`), Stage 14.1 (`Approved`), Stage 14.2 (`Ready for Review`), Stage 14.3 (`Implementation Complete — Manual Visual Verification Pending`)  
> **Stage berikutnya:** Stage 15 (`Planned — belum dimulai`)  
> **Automated Tests:** `223/223 PASS` (`0` fail, `0` cancelled, `0` skipped)  
> **Manual Browser Visual Inspection:** `PENDING` (`NO_HEADLESS_BROWSER` — Chromium/Playwright tidak tersedia di kontainer)

---

## 1. Stage Overview & Objectives

Stage 14.4 mengembangkan workspace `/files` dari daftar proyek khusus **HF Frame** menjadi **hub proyek terpadu (*All Projects*) untuk platform payung HF Studio**, lengkap dengan identitas produk yang jelas, route per produk yang koeksisten aman dengan route editor kanonik `/files/frame/:uuid`, serta halaman *Coming Soon* yang jujur untuk empat produk masa depan yang belum diimplementasikan.

Tujuan utama Stage 14.4:
1. Menjadikan `/files` sebagai **All Projects workspace** resmi milik **HF Studio** (menggunakan logo HF Studio di brand sidebar atas, filter tab produk, dan navigasi produk).
2. Menambahkan route khusus produk **`/files/frame/`** (dan `/files/frame`) yang koeksisten aman dengan route kanonik editor **`/files/frame/:uuid`**.
3. Menyediakan route *Coming Soon* yang jujur untuk **`/files/cut/`**, **`/files/deck/`**, **`/files/sketch/`**, dan **`/files/doc/`** tanpa editor palsu, tanpa daftar proyek palsu, dan tanpa tombol pembuatan palsu.
4. Menyimpan dan menormalisasi identitas produk di `documents.metadata_json.product` (nol migrasi skema database), dengan seluruh dokumen lama tanpa `product` otomatis diselesaikan sebagai **`frame` (`HF Frame`)** tanpa pernah menebak dari judul/nama file.
5. Mengganti ikon SVG file generik pada kartu proyek, baris tabel list, dan hasil pencarian live search **HF Frame** dengan aset logo aktual **`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`**.
6. Menjaga seluruh fitur workspace, keamanan (auth, CSRF, RBAC, ownership isolation, `no-store`, sanitasi redirect, CSP tanpa inline `style=`/`on*=`), dan integritas database aktif `storage/hf-studio.db`.

---

## 2. Scope & Deliverables

### Masuk dalam Cakupan
- Registry produk terpusat di `packages/shared/src/products.js` (diekspor ulang dari `packages/shared/src/index.js`).
- Evolusi `/files` menjadi **All Projects** dengan filter bar produk (`ws-product-filter-bar`), dukungan query `?product=`, dan navigasi sidebar terpisah (`Workspace views` vs `Products`).
- Route `/files/frame` & `/files/frame/` (didaftarkan sebelum `/files/frame/:uuid`), serta route Coming Soon `/files/cut`, `/files/deck`, `/files/sketch`, `/files/doc` (dengan dan tanpa trailing slash).
- Resolusi, validasi, filtering, dan pengawetan `metadata_json.product` pada `projectService.js`, `projectController.js`, `webRoutes.js`, `cloneProjectRecord()`, dan `saveProjectDocument()`.
- Penggantian ikon SVG desain generik menjadi logo aktual **HF Frame** pada kartu Grid, baris List (`Type: HF Frame`), header `/files/frame/`, `/files/new`, dan popup Live Search.
- Penguatan `sanitizeWorkspaceReturnUrl()` dan `sanitizePreservedSearch()` untuk mendukung route produk baru dan query `product`.
- Dokumentasi resmi `docs/stages/STAGE-14.4.md` serta sinkronisasi seluruh dokumen proyek, arsitektur, database, changelog, testing, dan `docs/FULL/`.
- Suite pengujian baru `tests/stage14-4-multi-product-workspace.test.js` dan pembaruan assertion lama Stage 10.x/12.2 yang terdampak perubahan copy/ikon yang disengaja.

### Di Luar Cakupan (Tidak Dilakukan)
- Tidak ada implementasi editor palsu atau fungsionalitas untuk **HF Cut**, **HF Deck**, **HF Sketch**, maupun **HF Doc**.
- Tidak ada perubahan fungsionalitas editor **HF Frame** atau awal pengembangan **Stage 15 — Prototyping**.
- Tidak ada migrasi skema SQLite baru (`database/migrations/0000`–`0003` tidak diubah).
- Tidak ada modifikasi, reset, atau penghapusan data pengguna di `storage/hf-studio.db`.
- Stage 14.3 maupun Stage 14.4 **belum** berstatus `Approved` sampai inspeksi visual browser manual selesai.

---

## 3. Product Hierarchy & Availability Matrix

| Produk | ID (`product`) | Status | Route Workspace | Perilaku di `/files` | Logo / Penanda |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **HF Studio** | *(umbrella)* | Active platform | `/files` (`All Projects`) | Hub terpadu seluruh proyek pengguna dengan tab filter produk | `/assets/hf-studio-logo.png` |
| **HF Frame** | `frame` *(default)* | **Available now** | `/files/frame/` *(editor: `/files/frame/:uuid`)* | Menampilkan proyek lama & baru HF Frame; mendukung pembuatan proyek baru & seluruh aksi workspace | `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` |
| **HF Cut** | `cut` | **Coming soon** | `/files/cut/` | Tab/navigasi produk & panel informasi jujur; tanpa editor palsu atau kontrol buat proyek | Glyph monoline + label `Soon` |
| **HF Deck** | `deck` | **Coming soon** | `/files/deck/` | Tab/navigasi produk & panel informasi jujur; tanpa editor palsu atau kontrol buat proyek | Glyph monoline + label `Soon` |
| **HF Sketch** | `sketch` | **Coming soon** | `/files/sketch/` | Tab/navigasi produk & panel informasi jujur; tanpa editor palsu atau kontrol buat proyek | Glyph monoline + label `Soon` |
| **HF Doc** | `doc` | **Coming soon** | `/files/doc/` | Tab/navigasi produk & panel informasi jujur; tanpa editor palsu atau kontrol buat proyek | Glyph monoline + label `Soon` |

---

## 4. Logo & Asset Separation

Dua aset logo tetap terpisah sepenuhnya dan tidak pernah saling menggantikan:

| Brand | Served URL | Filesystem Path | Penggunaan Stage 14.4 |
| :--- | :--- | :--- | :--- |
| **HF Studio** | `/assets/hf-studio-logo.png` | `public/assets/hf-studio-logo.png` | Brand utama di bagian atas `workspace-sidebar.ejs` (`href="/files"`), homepage `/`, dan identitas platform payung |
| **HF Frame** | `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | `public/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | Sidebar `Products → HF Frame`, header `/files/frame/`, `/files/new`, kartu Grid, baris List (`ws-product-emblem`), hasil Live Search (`ws-search-result-emblem`), dan editor topbar |

---

## 5. Data Model (`documents.metadata_json.product` — Zero DB Migration)

Stage 14.4 **tidak** mengubah skema database SQLite dan **tidak** menambahkan file migrasi Drizzle (`appliedMigrationCount` tetap `4`, `0000`–`0003` tidak tersentuh).

- **Field:** `documents.metadata_json` menyimpan properti string `product` (nilai valid: `'frame' | 'cut' | 'deck' | 'sketch' | 'doc'`).
- **Resolusi proyek lama:** `resolveProjectProduct(rawMetadataJson)` memetakan dokumen tanpa `metadata_json.product` (atau nilai tidak dikenal/tidak valid) secara deterministik ke **`'frame'` (`HF Frame`)**. Klasifikasi **tidak pernah** dilakukan berdasarkan judul atau nama file.
- **Rekam aktif terverifikasi (`storage/hf-studio.db`):**
  - User: `usr_9516964d-5459-45cc-9597-e08479857ef6` (`hfplays`, `admin`, `active`) — utuh.
  - Document: `doc_020601ab-e706-408f-bf94-01b6ddd4c708` (`title: "Untitled"`, `metadata_json: {"folder":"All Files","_thumbnail":{"revision":18,...}}`, `is_trashed: 0`) — utuh dan otomatis terselesaikan sebagai **`frame` (`HF Frame`)** tanpa menulis ulang database.
- **Pembuatan proyek baru (`createProject`):**
  - Default kosong/tidak dikirim → `'frame'`.
  - Nilai tidak dikenal → HTTP `400` dengan `code: 'INVALID_PRODUCT'`.
  - Produk *Coming Soon* (`cut`, `deck`, `sketch`, `doc`) → HTTP `400` dengan `code: 'PRODUCT_NOT_AVAILABLE'`.
  - Menyimpan `product` secara eksplisit di `metadata_json` dan rincian `audit_logs`.
- **Perlindungan dari manipulasi autosave & duplikasi:**
  - `saveProjectDocument()` selalu menimpa kembali `mergedMetaObj.product = resolveProjectProduct(existingMetaObj)` sehingga payload snapshot klien tidak dapat menghapus atau memalsukan `product`.
  - `cloneProjectRecord()` secara eksplisit menyalin/menormalisasi `clonedMetaObj.product = resolveProjectProduct(sourceDoc.metadata_json)`.
  - `thumbnailService.js` hanya memperbarui `metaObj._thumbnail` sehingga key `product` tetap utuh.
- **Validasi query filter:** `listUserProjects()` dan `searchWorkspace()` menolak nilai `product` tidak valid dengan HTTP `400 INVALID_PRODUCT`, serta menerapkan filter **setelah** isolasi kepemilikan `WHERE d.user_id = ? AND d.is_trashed = ?`.

---

## 6. Routing & URL Structure

| Route | Method | Auth | Perilaku Stage 14.4 |
| :--- | :--- | :--- | :--- |
| `/files` | `GET` | `requireAuth`, `requirePasswordChanged` | Hub **All Projects** HF Studio; mendukung `?product=`, `?layout=`, `?sort=` |
| `/files/frame` & `/files/frame/` | `GET` | `requireAuth`, `requirePasswordChanged` | Workspace khusus **HF Frame** (didaftarkan **sebelum** `/files/frame/:uuid`) |
| `/files/frame/:uuid` | `GET` | `requireAuth`, `requirePasswordChanged` | Route kanonik editor **HF Frame** (`projectMetaJson` kini menyertakan `"product":"frame"`) |
| `/files/cut` & `/files/cut/` | `GET` | `requireAuth`, `requirePasswordChanged` | Halaman *Coming Soon* jujur **HF Cut** (tanpa daftar proyek/kontrol buat palsu) |
| `/files/deck` & `/files/deck/` | `GET` | `requireAuth`, `requirePasswordChanged` | Halaman *Coming Soon* jujur **HF Deck** |
| `/files/sketch` & `/files/sketch/` | `GET` | `requireAuth`, `requirePasswordChanged` | Halaman *Coming Soon* jujur **HF Sketch** |
| `/files/doc` & `/files/doc/` | `GET` | `requireAuth`, `requirePasswordChanged` | Halaman *Coming Soon* jujur **HF Doc** |
| `/files/new` | `GET`/`POST` | `requireAuth`, `requirePasswordChanged` | Membawa `product` (default `frame`); menolak produk Coming Soon dengan HTTP `400` |
| `/files/design/:uuid` | `GET` | `requireAuth`, `requirePasswordChanged` | Dipertahankan: redirect `302` ke `/files/frame/:uuid#` |
| `/files/project/:slug` | `GET` | `requireAuth`, `requirePasswordChanged` | Dipertahankan: redirect `302` ke `/files/frame/:uuid#` |
| `/files/recent`, `/files/trash`, `/files/folder/:uuid`, `/files/settings` | `GET` | `requireAuth`, `requirePasswordChanged` | Tetap berfungsi penuh dengan navigasi sidebar & breadcrumb `All Projects` |

*(Semua permintaan unauthenticated ke `/files`, `/files/frame/`, `/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/`, `/files/frame/:uuid`, dan `/files/design/:uuid` mengembalikan `302` ke `/login?next=<encoded>#` dengan `Cache-Control: no-store`.)*

---

## 7. Unified Workspace UI, Sidebar & Anti-AI-Slop Refinement

- **Sidebar (`apps/web/views/partials/workspace-sidebar.ejs`):**
  - Bagian atas menampilkan merek payung **HF Studio** dengan logo `/assets/hf-studio-logo.png` (`href="/files"`).
  - Input Live Search membawa `data-ws-product` agar pencarian di `/files/frame/` otomatis ter-scope ke `product=frame`.
  - Navigasi dibagi tegas menjadi dua grup aksesibel:
    - `aria-label="Workspace views"`: `All Projects`, `Recent`, `Trash`.
    - `aria-label="Products"`: `HF Frame` (dengan logo aktual + jumlah proyek) serta `HF Cut`, `HF Deck`, `HF Sketch`, `HF Doc` (dengan penanda tipis `Soon`).
- **Hub `/files` (`apps/web/views/pages/files.ejs`):**
  - Menampilkan filter bar produk (`ws-product-filter-bar`) yang hanya muncul di hub terpadu `/files` (bukan di route khusus `/files/frame/`).
  - Kartu Grid mengganti SVG dokumen generik dengan `<img class="ws-product-emblem" src="/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png" ... />` dan menampilkan metadata aktivitas **`HF Frame · Edited ...` / `HF Frame · Viewed ...`**.
  - Tabel List menampilkan ikon logo aktual dan kolom `Type` bertuliskan **`HF Frame`** (bukan `Design` atau status dokumen).
  - Opsi root pemindahan proyek diperbarui menjadi `All Projects (No Folder)`.
  - Seluruh form pembuatan proyek menyertakan `<input type="hidden" name="product" value="frame" />`.
- **Halaman *Coming Soon*:**
  - Merender panel jujur `data-ws-coming-soon-panel` (`"<Product> is not available yet"`).
  - Menyembunyikan `+ New Project`, `+ New Folder`, dropdown sort, dan tombol switch Grid/List di dalam `<main class="ws-main">`.
  - Tidak menampilkan daftar proyek palsu atau tombol aksi non-fungsional.
- **Client Scripts & Styles:**
  - `apps/web/public/js/components/workspaceSearch.js`: meneruskan query `product`, merender emblem logo HF Frame (`ws-search-result-emblem`), serta menghapus helper SVG lama `createProjectIconSvg()`.
  - `apps/web/public/js/pages/files.js`: menambahkan `buildProductIconElement(project)`, menggunakan emblem logo HF Frame di render dinamis kartu/baris, menyertakan `data-project-product` dan `productName`, melestarikan route/query produk di `buildReturnToUrl()`, serta menghapus helper SVG lama `buildDesignSvgIcon()`.
  - `apps/web/public/css/site.css`: menambahkan bagian `8. Stage 14.4 — Unified Multi-Product Workspace Styles` (dengan breakpoint responsif `1024px`, `768px`, `430px`) yang selaras dengan palet UI3 dark-neutral.

---

## 8. Security, Isolation & CSP Safeguards

- **Strict CSP Compliance:** Nol atribut inline `style=` maupun event handler `on*=` di seluruh template EJS yang diubah (`files.ejs`, `workspace-sidebar.ejs`, `file-new.ejs`, `settings.ejs`) serta pada respons live HTML `/` dan `/login`.
- **Ownership & Tenant Isolation:** Filtering produk selalu dijalankan setelah klausa kepemilikan pengguna (`d.user_id = ? AND d.is_trashed = ?`); pengujian integrasi memverifikasi proyek privat milik Bob tidak pernah muncul di `/files`, `/files/frame/`, maupun `/api/projects`.
- **Input & Query Allowlisting:** `product` divalidasi lewat registry statis (`STUDIO_PRODUCT_MAP`), menolak ID asing (`400 INVALID_PRODUCT`) dan menolak pembuatan proyek Coming Soon (`400 PRODUCT_NOT_AVAILABLE`).
- **Redirect Safety:** `sanitizeWorkspaceReturnUrl()` hanya mengizinkan path workspace internal ter-allowlist (`/files`, `/files/frame/`, `/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/`), tetap memblokir URL editor `/files/frame/:uuid` dan host eksternal. `sanitizePreservedSearch()` meng-allowlist kunci `'product'`.
- **Tamper Resistance:** `saveProjectDocument()` menolak override `metadata_json.product` dari snapshot klien selama autosave.
- **Cache Control:** Seluruh respons HTML dan redirect auth mengirimkan `Cache-Control: no-store`.

---

## 9. Modified & Created Files

### Shared Registry
- `packages/shared/src/products.js` *(new)*
- `packages/shared/src/index.js`

### Server & Routing
- `apps/server/src/services/projectService.js`
- `apps/server/src/controllers/projectController.js`
- `apps/server/src/middleware/auth.js`
- `apps/web/routes/webRoutes.js`

### Views, Client Scripts & Styles
- `apps/web/views/partials/workspace-sidebar.ejs`
- `apps/web/views/pages/files.ejs`
- `apps/web/views/pages/file-new.ejs`
- `apps/web/views/pages/settings.ejs`
- `apps/web/public/js/components/workspaceSearch.js`
- `apps/web/public/js/pages/files.js`
- `apps/web/public/css/site.css`

### Tests
- `tests/stage14-4-multi-product-workspace.test.js` *(new — 4 unit + integration tests)*
- `tests/stage10-5-files-autosave.test.js`
- `tests/stage10-6-routing-identity.test.js`
- `tests/stage10-6-2-refresh-preserve.test.js`
- `tests/stage10-8-files-workspace.test.js`
- `tests/stage10-10-multiselect-url-identity.test.js`
- `tests/stage12-2-thumbnails.test.js`

---

## 10. Automated Verification Results

| Pemeriksaan | Hasil Aktual | Status |
| :--- | :--- | :--- |
| `node --test --test-reporter=spec tests/stage14-4-multi-product-workspace.test.js` | **`4/4` passed**, `0` fail (`3456.151459ms`) | `PASS` |
| `npm test` (`node --test tests/*.test.js`) | **`223/223` passed**, `0` fail, `0` cancelled, `0` skipped (`35373.913324ms`) | `PASS` |
| `compile_applet` | `Build succeeded - the applet is compiled` | `PASS` |
| `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 183 JavaScript modules.` | `PASS` |
| `npm run db:check` | `healthy: true` pada `/app/applet/storage/hf-studio.db` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `documents: 1`, `pages: 1`, `users: 1`, `audit_logs: 3`, `user_sessions: 1`, `folders: 0`, `assets: 0`) | `PASS` |
| `npx drizzle-kit check` | `Everything's fine` | `PASS` |

---

## 11. Live HTTP Verification Results (Port `3000`)

Diperiksa setelah `restart_dev_server`:

| Endpoint | HTTP Status | Header / Verifikasi | Status |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | `200` | `status: "ok"`, `app: "hf-studio"`, `connected: true`, `appliedMigrations: 4`, `tableCount: 7`, `documentCount: 1`, `csp=present` | `PASS` |
| `GET /` | `200` | `cc=no-store`, `csp=present`, `inlineStyle=false`, `inlineHandler=false`, `bytes=52112` | `PASS` |
| `GET /login` | `200` | `cc=no-store`, `csp=present`, `inlineStyle=false`, `inlineHandler=false`, `bytes=5601` | `PASS` |
| `GET /files` *(unauth)* | `302` | `loc=/login?next=%2Ffiles#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/frame/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fframe%2F#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/frame` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fframe#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/cut/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fcut%2F#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/deck/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fdeck%2F#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/sketch/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fsketch%2F#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/doc/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fdoc%2F#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/frame/020601ab-e706-408f-bf94-01b6ddd4c708` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fframe%2F020601ab-e706-408f-bf94-01b6ddd4c708#`, `cc=no-store`, `csp=present` | `PASS` |
| `GET /files/design/020601ab-e706-408f-bf94-01b6ddd4c708` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fdesign%2F020601ab-e706-408f-bf94-01b6ddd4c708#`, `cc=no-store`, `csp=present` | `PASS` |

---

## 12. Pending Manual Browser Visual Verification Checklist

Status: **`PENDING` — Belum Dilakukan** (`which chromium google-chrome playwright` tidak menemukan headless browser di kontainer).

### Desktop (`1440px` & `1024px`)
- [ ] Brand sidebar atas menampilkan logo **HF Studio** (`/assets/hf-studio-logo.png`) terpisah dari logo **HF Frame**.
- [ ] Grup navigasi sidebar `Workspace views` (`All Projects`, `Recent`, `Trash`) dan `Products` (`HF Frame` dengan emblem + count, `HF Cut`/`HF Deck`/`HF Sketch`/`HF Doc` dengan label `Soon`) sejajar dan kontrasnya baik.
- [ ] Hub `/files` menampilkan filter bar produk (`ws-product-filter-bar`), kartu Grid dengan emblem aktual **HF Frame** + label `HF Frame · Edited/Viewed`, dan List view dengan kolom `Type: HF Frame`.
- [ ] Route `/files/frame/` menampilkan header dengan emblem **HF Frame**, tanpa filter bar hub `/files`, dan tetap mendukung pembuatan proyek baru, drag-and-drop, multi-select, sort, serta context menu.
- [ ] Live search di `/files` dan `/files/frame/` merender emblem logo **HF Frame** dengan rapi tanpa clipping.
- [ ] Keempat route *Coming Soon* (`/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/`) menampilkan panel jujur tanpa kontrol `+ New Project`, `+ New Folder` (header), sort dropdown, maupun layout switch.
- [ ] Nol error console, nol 404 aset gambar, dan nol pelanggaran CSP saat berpindah antar-route dan membuka editor `/files/frame/:uuid`.

### Tablet & Mobile (`768px`, `430px`, `360px`)
- [ ] Filter bar produk dan header workspace tidak meluber secara horizontal (`overflow-x`).
- [ ] Grid kartu dan tabel List (dengan wrapper scroll horizontal bila perlu) tetap proporsional dan tombol tetap nyaman disentuh.
- [ ] Panel *Coming Soon* memiliki padding dan hierarki tipografi yang seimbang di layar kecil.

---

## 13. Known Limitations & Remaining Issues

- **Manual browser visual inspection belum dilakukan** karena keterbatasan kontainer (`NO_HEADLESS_BROWSER`). Baik Stage 14.3 maupun Stage 14.4 tidak boleh ditandai `Approved` sebelum verifikasi visual manual dikonfirmasi pemilik proyek.
- **Compatibility constant:** `packages/shared/src/index.js` masih menyimpan `APP_INFO.name = 'HF Fig'` agar tidak memutus ekspektasi Stage 00–14 yang tidak berada dalam cakupan Stage 14.4.
- **Sidebar Folders button pada halaman *Coming Soon*:** Tombol `+ New` di bagian Folders tree sidebar tetap dipertahankan sebagai bagian dari pohon folder global workspace; header utama `<main class="ws-main">` tidak menampilkan kontrol pembuatan proyek/folder palsu di halaman *Coming Soon*.
- **Runtime Node.js:** Aktif pada `v22.24.0`; target `v26.15.1 LTS` masih `PENDING RUNTIME MIGRATION`.

---

## 14. Acceptance Criteria & Checklist

- [x] Stage 14.4 terdaftar di `docs/ROADMAP.md`; Stage 14.3 tetap `Implementation Complete — Manual Visual Verification Pending`; Stage 15 tetap `Planned`.
- [x] `/files` berfungsi sebagai hub terpadu **All Projects** milik **HF Studio** dengan filter produk dan tanpa duplikasi record.
- [x] Proyek lama tanpa `metadata_json.product` otomatis terselesaikan sebagai **HF Frame** (`frame`) tanpa klasifikasi berdasarkan judul.
- [x] Route `/files/frame/` (& `/files/frame`) koeksisten aman dengan route editor kanonik `/files/frame/:uuid` serta redirect legacy `302` `/files/design/:uuid` & `/files/project/:slug`.
- [x] Route `/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/` menampilkan status *Coming Soon* yang jujur tanpa editor atau kontrol palsu.
- [x] Logo **HF Studio** (`/assets/hf-studio-logo.png`) dan logo **HF Frame** (`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`) tetap terpisah; ikon SVG generik HF Frame diganti logo aktual.
- [x] Nol migrasi skema database baru; data pengguna di `storage/hf-studio.db` dan migrasi historis `0000`–`0003` utuh.
- [x] Seluruh kontrol keamanan (ownership isolation, `INVALID_PRODUCT`/`PRODUCT_NOT_AVAILABLE`, tamper-resistant autosave, `sanitizeWorkspaceReturnUrl`, `no-store`, zero inline `style=`/`on*=`) lulus uji.
- [x] Seluruh tes otomatis (`223/223`), build, lint (`183` modul JS), `db:check`, `drizzle-kit check`, dan live HTTP checks lulus.
- [ ] Inspeksi visual browser manual (desktop, tablet, mobile) selesai dan disetujui pemilik proyek.

---

## 15. Final Stage Status & Next-Stage Dependency

- **Stage 14.3 Status:** **`Implementation Complete — Manual Visual Verification Pending`** *(bukan `Approved`)*.
- **Stage 14.4 Status:** **`Implementation Complete — Manual Visual Verification Pending`** *(bukan `Approved`)*.
- **Stage 15 — Prototyping:** **`Planned — belum dimulai`**.
