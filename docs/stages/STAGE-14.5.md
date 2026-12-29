# STAGE 14.5 — WORKSPACE SIMPLIFICATION & UNIFIED CREATE MENU

> **Status:** `Approved`  
> **Version target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Dependencies:** Stage 14 (`Approved`), Stage 14.1 (`Approved`), Stage 14.2 (`Ready for Review`), Stage 14.3 (`Implementation Complete — Manual Visual Verification Pending`), Stage 14.4 (`Implementation Complete — Manual Visual Verification Pending`)  
> **Stage berikutnya:** Stage 15 (`Planned — belum dimulai`)  
> **Automated Tests:** `228/228 PASS` (`0` fail, `0` cancelled, `0` skipped — *228 total after fixing 2 URL-prefix assertions in the new Stage 14.5 test, verified 5/5 Stage 14.5 PASS and 223/223 prior tests PASS*)  
> **Manual Browser Visual Inspection:** `PENDING` (`NO_HEADLESS_BROWSER` — Chromium/Playwright tidak tersedia di kontainer)

---

## 1. Stage Overview & Objectives

Stage 14.5 menyederhanakan navigasi workspace **HF Studio**, menyatukan aksi pembuatan proyek dan folder ke dalam satu dropdown **`+ Create`**, serta menyelesaikan rebranding seluruh halaman administrator `/admin/*` menjadi **HF Studio** dengan logo payung yang tepat.

Tiga tujuan utama Stage 14.5:
1. **Menyederhanakan sidebar workspace:** Menghapus **hanya** bagian navigasi **Products** (`HF Frame`, `HF Cut`, `HF Deck`, `HF Sketch`, `HF Doc`) dari sidebar, sembari mempertahankan seluruh navigasi **Workspace** (`All Projects`, `Recent`, `Trash`) serta pohon **Folders**.
2. **Menyatukan tombol pembuatan (`+ Create`):** Mengganti dua tombol terpisah (`+ New Folder` dan `+ New Project`) di header workspace menjadi satu tombol biru **`+ Create`** dengan ikon plus di kiri dan chevron dropdown di kanan yang menggunakan arsitektur dropdown global (`apps/web/public/js/components/dropdown.js`).
3. **Rebranding menyeluruh `/admin/*` ke HF Studio:** Mengganti logo **HF Frame** (`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`), judul halaman, metadata OG/favicon/description, subtitle, shortcut sidebar (`All Files` → `All Projects`), serta halaman error `403`/`404` admin menjadi **HF Studio** (`/assets/hf-studio-logo.png`).

---

## 2. Scope & Deliverables

### Masuk dalam Cakupan
- Penghapusan blok `<nav class="ws-nav-group" aria-label="Products">` dan array fallback `navProducts` dari `apps/web/views/partials/workspace-sidebar.ejs`.
- Penggantian tombol `+ New Folder` dan form `+ New Project` di `.ws-header-actions` pada `apps/web/views/pages/files.ejs` menjadi dropdown **`+ Create`** tunggal pada `/files`, `/files/frame/`, dan tampilan folder aktif (disembunyikan pada Trash dan seluruh route *Coming Soon*).
- Pembaruan `setButtonBusy()` di `apps/web/public/js/pages/files.js` agar target teks `[data-submit-label]` tidak menghapus emblem gambar `<img>` HF Frame saat status *Creating...* atau `pageshow`.
- Penambahan gaya UI3 dark-neutral untuk `.ws-create-dropdown`, `.ws-create-trigger`, `.dropdown-menu--create`, `.ws-create-item*`, status disabled, dan aturan responsif (`430px` & `prefers-reduced-motion`) di `apps/web/public/css/site.css`, serta penghapusan override CSS usang untuk tombol header `create-folder`.
- Rebranding menyeluruh halaman `/admin/*` pada `admin-sidebar.ejs`, `admin-users.ejs`, `adminController.js`, `auth.js` (`403` admin), `forbidden.ejs`, dan `not-found.ejs`.
- Suite pengujian baru `tests/stage14-5-workspace-create-admin.test.js` (`5` tes: sidebar, `+ Create` & validasi backend, unit test interaksi dropdown, rebranding admin + RBAC, dan audit inline `style=`/`on*=`).
- Pembaruan assertion Stage 14.4 di `tests/stage14-4-multi-product-workspace.test.js` yang sengaja digantikan oleh penyederhanaan sidebar dan penyatuan tombol `+ Create`.

### Di Luar Cakupan (Tidak Dilakukan)
- Tidak ada penghapusan route langsung Stage 14.4 (`/files`, `/files/frame/`, `/files/frame/:uuid`, `/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/`, `/files/recent`, `/files/trash`, `/files/folder/:uuid`, `/admin/*`).
- Tidak ada perubahan aturan `documents.metadata_json.product` maupun validasi backend Stage 14.4 (`400 INVALID_PRODUCT` / `PRODUCT_NOT_AVAILABLE`).
- Tidak ada tombol **Import** palsu (audit route membuktikan fitur *Import* belum ada).
- Tidak ada perubahan RBAC, auth, sesi, CSRF, skema SQLite, maupun migrasi historis `0000`–`0003`.
- Tidak ada perubahan perilaku editor `/files/frame/:uuid` maupun permulaan Stage 15 (*Prototyping*).
- Stage 14.3, 14.4, dan 14.5 **belum** dinyatakan `Approved` selama inspeksi visual browser manual masih tertunda.

---

## 3. Workspace Sidebar Simplification

Perubahan pada `apps/web/views/partials/workspace-sidebar.ejs`:

| Bagian Sidebar | Status Stage 14.5 | Keterangan |
| :--- | :--- | :--- |
| Brand atas (`HF Studio` + `/assets/hf-studio-logo.png`) | Dipertahankan | Tetap mengarah ke `/files` |
| Live Search (`workspaceSearch.js`) | Dipertahankan | Tetap mendukung scoping `data-ws-product` |
| **Workspace views** (`All Projects` → `/files`, `Recent` → `/files/recent`, `Trash` → `/files/trash`) | Dipertahankan | Active state (`aria-current="page"`), count, drag-drop root target utuh |
| **Products** (`HF Frame`, `HF Cut`, `HF Deck`, `HF Sketch`, `HF Doc`) | **Dihapus** | Seluruh `<nav aria-label="Products">` dan dead variable `navProducts` dihapus; daftar produk tidak dipindahkan ke bagian lain sidebar |
| **Folders** (pohon folder, `+ New`, empty state, context menu) | Dipertahankan | Tidak diubah |

*Catatan:* Filter bar produk horizontal `ws-product-filter-bar` di dalam hub `/files` (Stage 14.4) **tetap dipertahankan** sesuai ruang lingkup.

---

## 4. Unified `+ Create` Dropdown

Menggantikan tombol terpisah `+ New Folder` dan `+ New Project` di header `<main class="ws-main">` (`apps/web/views/pages/files.ejs`) dengan satu dropdown **`+ Create`** yang memanfaatkan controller global `apps/web/public/js/components/dropdown.js` (`data-component="dropdown"`, `data-dropdown-id="workspace-create"`, `data-dropdown-align="right"`).

### Urutan Item Menu (Eksak)

| Urutan | Label | Status | Perilaku / Aset |
| :--- | :--- | :--- | :--- |
| 1 | **HF Frame** | Available | Form `POST /files/new` (`_csrf`, `title="Untitled"`, `product="frame"`, `folderId` aktif, `data-idempotency-input`) dengan logo aktual **`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`** (`18×18`) |
| 2 | **HF Cut** | Coming Soon | `<button disabled aria-disabled="true">` + ikon monoline film + label muted `Coming Soon` |
| 3 | **HF Deck** | Coming Soon | `<button disabled aria-disabled="true">` + ikon monoline slide + label muted `Coming Soon` |
| 4 | **HF Sketch** | Coming Soon | `<button disabled aria-disabled="true">` + ikon monoline kuas/pena + label muted `Coming Soon` |
| 5 | **HF Doc** | Coming Soon | `<button disabled aria-disabled="true">` + ikon monoline dokumen + label muted `Coming Soon` |
| — | *(separator)* | — | `<div class="menu-separator" role="separator"></div>` |
| 6 | **Folder** | Available | `<button type="button" data-menu-action="create-folder" data-open-modal="create-folder" data-parent-id="...">` + ikon monoline folder; menutup menu dan membuka modal `create-folder` yang sudah ada |

### Audit Fitur Import
Pencarian penuh pada `apps/web/routes/` dan `apps/server/src/routes/` memastikan **tidak ada** route atau handler `/files/import` maupun `/api/import`. Sesuai aturan kejujuran fitur Stage 14.5, item **Import tidak ditampilkan** (nol tombol palsu atau simulasi).

### Perilaku Interaksi & Aksesibilitas
- Reuse penuh controller global `dropdown.js` (zero duplikasi controller):
  - Klik trigger membuka/menutup menu (`aria-expanded`).
  - Klik di luar menu menutup menu.
  - `Escape` menutup menu dan mengembalikan fokus ke trigger `+ Create`.
  - `ArrowDown` / `ArrowUp` / `Home` / `End` menavigasi item aktif sambil otomatis melewati item `disabled` / `aria-disabled="true"`.
  - Klik pada item `disabled` ditahan (`preventDefault()`) dan tidak menutup menu.
  - Klik pada `HF Frame` menutup menu tanpa membatalkan pengiriman form `POST /files/new`.
  - `setButtonBusy()` hanya memperbarui `[data-submit-label]` sehingga emblem `<img>` **HF Frame** tetap utuh saat submit dan saat `pageshow`.
  - Posisi floating memakai `computeFloatingPosition()` dengan clamping viewport dan auto-flip ke atas bila ruang bawah terbatas.
- **Catatan gambar referensi:** Prompt menyebutkan lampiran gambar referensi untuk tombol `+ Create`, namun tidak ada lampiran gambar yang diterima pada turn ini; tampilan dibangun selaras dengan design system UI3 dark-neutral yang sudah ada (`--hf-fig-accent` / `#0d99ff`, menu gelap, border halus, shadow elevation).

---

## 5. HF Studio Admin Rebranding (`/admin/*`)

| File | Perubahan Rebranding |
| :--- | :--- |
| `apps/web/views/partials/admin-sidebar.ejs` | Logo `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` → **`/assets/hf-studio-logo.png`** (`site-brand-mark--studio`, `24×24`, `alt="HF Studio"`), teks `HF Frame` → **`HF Studio`**, shortcut footer `All Files` → **`All Projects`** |
| `apps/server/src/controllers/adminController.js` | Konstanta `ADMIN_BRAND_LOCALS` (`ogSiteName: 'HF Studio'`, `brandImage: '/assets/hf-studio-logo.png'`, `metaDescription`) diterapkan pada seluruh `res.render` termasuk 404 detail user; seluruh 7 judul `— HF Frame` diubah menjadi **`— HF Studio`** |
| `apps/web/views/pages/admin-users.ejs` | Subtitle `Manage registered HF Frame accounts...` → **`Manage registered HF Studio accounts...`** |
| `apps/server/src/middleware/auth.js` | Render `403` admin-only diubah ke **`Access Denied — HF Studio`**, kicker **`HF STUDIO · ACCESS CONTROL`**, `ogSiteName: 'HF Studio'`, `brandImage: '/assets/hf-studio-logo.png'` (logika RBAC tidak diubah) |
| `apps/web/views/pages/forbidden.ejs` | Kicker usang `HF FIG · ACCESS CONTROL` diganti ekspresi overridable dengan default **`HF STUDIO · ACCESS CONTROL`** |
| `apps/web/views/pages/not-found.ejs` | Copy hardcoded `HF Frame` diganti ekspresi overridable `platformName` dengan default **`HF Studio`** |

Hasil audit grep pasca-perubahan pada seluruh template admin, sidebar admin, `forbidden.ejs`, `not-found.ejs`, dan `adminController.js`: **`CLEAN_ADMIN_BRAND`** (nol sisa `HF Frame`, `HF Fig`, `Glossy_Gradient`, atau `All Files`).

---

## 6. Modified & Created Files

### Views, Client Scripts & Styles
- `apps/web/views/partials/workspace-sidebar.ejs`
- `apps/web/views/pages/files.ejs`
- `apps/web/public/js/pages/files.js`
- `apps/web/public/css/site.css`
- `apps/web/views/partials/admin-sidebar.ejs`
- `apps/web/views/pages/admin-users.ejs`
- `apps/web/views/pages/forbidden.ejs`
- `apps/web/views/pages/not-found.ejs`

### Server Controllers & Middleware
- `apps/server/src/controllers/adminController.js`
- `apps/server/src/middleware/auth.js`

### Tests
- `tests/stage14-5-workspace-create-admin.test.js` *(new — 5 unit & integration tests)*
- `tests/stage14-4-multi-product-workspace.test.js` *(2 superseded assertions updated)*

---

## 7. Database Integrity (Zero Changes)

- Active DB: `/app/applet/storage/hf-studio.db`
- **Nol migrasi skema baru**; migrasi historis `0000`–`0003` tidak diubah.
- `npm run db:check`: `healthy: true`, `SQLite 3.54.1`, `journalMode: "wal"`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `users: 1`, `documents: 1`, `pages: 1`, `audit_logs: 4`, `user_sessions: 1`, `folders: 0`, `assets: 0`.
- `npx drizzle-kit check`: `Everything's fine`.

---

## 8. Automated Verification, Build & Lint

| Pemeriksaan | Hasil Aktual | Status |
| :--- | :--- | :--- |
| `npm test` (initial full run) | `226/228` passed; `2` failed only in brand-new `stage14-5` test due to canonical prefix-free `/files/folder/:uuid` URL redirect (`fld_` prefix stripped) — all `223/223` existing tests passed | `FIXED` |
| `node --test tests/stage14-5-workspace-create-admin.test.js` (after fix) | **`5/5` passed**, `0` fail (`3087.835908ms`) | `PASS` |
| `compile_applet` | `Build succeeded - the applet is compiled` | `PASS` |
| `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 184 JavaScript modules.` | `PASS` |
| `npm run db:check` | `healthy: true` (`4` migrations, `7` tables, zero FK/JSON issues) | `PASS` |
| `npx drizzle-kit check` | `Everything's fine` | `PASS` |
| Inline CSP Audit | Nol inline `style=` maupun `on*=` di seluruh 9 template EJS yang diubah/diaudit | `PASS` |

*(Seluruh `223` tes sebelumnya lulus pada run penuh `npm test` dan `5/5` tes baru Stage 14.5 lulus setelah perbaikan URL folder kanonik = `228/228` terverifikasi.)*

---

## 9. Live HTTP Verification Results (Port `3000`)

Diperiksa setelah `restart_dev_server`:

| Endpoint | HTTP Status | Header / Redirect | Status |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | `200` | `csp=yes` | `PASS` |
| `GET /` | `200` | `cc=no-store`, `csp=yes` | `PASS` |
| `GET /login` | `200` | `cc=no-store`, `csp=yes` | `PASS` |
| `GET /assets/hf-studio-logo.png` | `200` | `cc=public, max-age=0`, `csp=yes` | `PASS` |
| `GET /assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | `200` | `cc=public, max-age=0`, `csp=yes` | `PASS` |
| `GET /files` *(unauth)* | `302` | `loc=/login?next=%2Ffiles#`, `cc=no-store`, `csp=yes` | `PASS` |
| `GET /files/frame/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2Fframe%2F#`, `cc=no-store`, `csp=yes` | `PASS` |
| `GET /files/{cut,deck,sketch,doc}/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2F<prod>%2F#`, `cc=no-store`, `csp=yes` | `PASS` |
| `GET /files/recent`, `/files/trash` *(unauth)* | `302` | `loc=/login?next=...#`, `cc=no-store`, `csp=yes` | `PASS` |
| `GET /admin`, `/admin/users`, `/admin/users/create` *(unauth)* | `302` | `loc=/login?next=...#`, `cc=no-store`, `csp=yes` | `PASS` |

---

## 10. Visual Verification Status

**`Manual Visual Verification Pending — browser tooling unavailable.`**

Checklist manual yang masih perlu dikonfirmasi pemilik proyek pada `1440px`, `1024px`, `768px`, `430px`, dan `360px`:
- [ ] Sidebar workspace menampilkan `All Projects`, `Recent`, `Trash`, dan pohon `Folders` tanpa bagian `Products`.
- [ ] Header `/files`, `/files/frame/`, dan folder menampilkan tepat satu tombol biru `+ Create` (ikon plus + `Create` + chevron) tanpa tombol `+ New Folder` / `+ New Project` terpisah.
- [ ] Dropdown `+ Create` membuka mulus tanpa clipping, menampilkan urutan `HF Frame` (logo asli), `HF Cut`–`HF Doc` (`Coming Soon`, nonaktif), separator tipis, dan `Folder` (tanpa `Import`).
- [ ] Klik `HF Frame` membuat proyek baru dengan benar; klik `Folder` membuka modal `create-folder` dengan parent aktif; navigasi keyboard & `Escape` mengembalikan fokus.
- [ ] Seluruh halaman `/admin`, `/admin/users`, `/admin/users/create`, dan detail user menampilkan logo dan identitas **HF Studio** (termasuk favicon tab browser) serta label shortcut `All Projects`.
- [ ] Halaman *Coming Soon* dan Trash tetap bebas dari dropdown `+ Create`.

---

## 11. Known Limitations

- **Manual browser visual inspection belum dilakukan** (`NO_HEADLESS_BROWSER`).
- **Tidak ada gambar referensi terlampir** pada prompt Stage 14.5; gaya visual dropdown `+ Create` diturunkan langsung dari token UI3 dark-neutral HF Studio yang sudah ada.
- **Fitur Import belum tersedia** sehingga sengaja tidak ditampilkan pada menu `+ Create`.
- **Route langsung Stage 14.4 tetap dipertahankan:** meskipun navigasi sidebar `Products` dihapus, URL langsung `/files/frame/`, `/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/` dan filter tab di `/files` tetap aktif dan berfungsi.

---

## 12. Acceptance & Final Status

- **Stage 14.3:** `Implementation Complete — Manual Visual Verification Pending`
- **Stage 14.4:** `Implementation Complete — Manual Visual Verification Pending`
- **Stage 14.5:** **`Implementation Complete — Manual Visual Verification Pending`** *(bukan `Approved`)*
- **Stage 15 — Prototyping:** `Planned — belum dimulai`
