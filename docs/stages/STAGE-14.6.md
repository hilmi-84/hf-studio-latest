# STAGE 14.6 — UNIFIED PRODUCT FILTER DROPDOWN

> **Status:** `Approved`  
> **Version target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Dependencies:** Stage 14 (`Approved`), Stage 14.1 (`Approved`), Stage 14.2 (`Ready for Review`), Stage 14.3 (`Implementation Complete — Manual Visual Verification Pending`), Stage 14.4 (`Implementation Complete — Manual Visual Verification Pending`), Stage 14.5 (`Implementation Complete — Manual Visual Verification Pending`)  
> **Stage berikutnya:** Stage 15 (`Planned — belum dimulai`)  
> **Automated Tests:** **`232/232` PASS** (`npm test`, `0` fail, `0` cancelled, `0` skipped, `32237.52481ms`, plus targeted `13/13` run on `stage14-6`/`14-5`/`14-4`)  
> **Manual Browser Visual Inspection:** `PENDING` (`NO_HEADLESS_BROWSER` — Chromium/Playwright tidak tersedia di kontainer)

---

## 1. Stage Overview & Objectives

Stage 14.6 mengganti navigasi filter produk horizontal (`ws-product-filter-bar`) pada halaman hub `/files` menjadi satu **Product Filter Dropdown** yang ringkas di dalam baris toolbar utama, tepat di sebelah kiri kontrol **Alphabetical** (`workspace-sort`) dan sakelar **Grid/List**.

Susunan toolbar target:

```
[Product Filter ▼] [Alphabetical ▼] [Grid] [List]
```

Tujuan utama:
1. Menghapus baris navigasi produk horizontal terpisah pada `/files`.
2. Menempatkan satu dropdown **Product Filter** bergaya UI3 dark-neutral (kontrol sekunder, bukan tombol biru `+ Create`) di samping kiri kontrol sort **Alphabetical** dan **Grid/List**.
3. Memastikan seluruh 6 opsi produk tampil dengan urutan baku dan **tetap dapat dipilih sebagai filter** (termasuk produk *Coming Soon* untuk melihat data proyek yang cocok, bila ada), sambil tetap mempertahankan seluruh pembatasan pembuatan proyek di backend maupun menu `+ Create`.
4. Mempertahankan seluruh query parameter aktif (`layout`, `sort`, `q`, `product`) di setiap tautan filter agar refresh halaman dan navigasi browser kembali/maju bekerja konsisten.

---

## 2. Scope & Deliverables

### Masuk dalam Cakupan
- Penghapusan blok `<nav class="ws-product-filter-bar">` serta CSS usang `.ws-product-filter-bar` / `.ws-product-tab*` dari `apps/web/views/pages/files.ejs` dan `apps/web/public/css/site.css`.
- Penambahan dropdown **`workspace-product-filter`** di dalam `.ws-controls-group` sebelum `workspace-sort` dan `.ws-layout-switch`, memakai controller global `apps/web/public/js/components/dropdown.js` (`data-component="dropdown"`, tanpa membuat controller duplikat).
- Pemisahan `isComingSoonRoute = Boolean(isProductRoute && isComingSoonProduct)` pada `apps/web/routes/webRoutes.js` agar:
  - Route khusus *Coming Soon* (`/files/cut/`, `/files/deck/`, `/files/sketch/`, `/files/doc/`) tetap tampil jujur sebagai panel `data-ws-coming-soon-panel` tanpa daftar proyek, tanpa `+ Create`, tanpa sort, dan tanpa layout switch (Stage 14.4).
  - Filter query hub (`/files?product=cut|deck|sketch|doc`) tetap menampilkan toolbar lengkap (`[Product Filter ▼] [Alphabetical ▼] [Grid] [List]`) dan mengembalikan rekaman proyek yang cocok bila ada, tanpa menampilkan folder yang tidak terkait atau tombol `Create First Project`.
- Perbaikan bug Stage 14.4 di `files.ejs` yang sebelumnya mereset parameter pencarian (`q: ''`) saat berpindah filter produk; seluruh opsi filter kini memakai `buildWorkspaceUrl({ product: opt.id })` untuk mempertahankan `layout`, `sort`, dan `q`.
- Aturan CSS responsif UI3 dark-neutral untuk `1440px`, `1024px`, `768px`, `430px`, dan `360px` serta dukungan `prefers-reduced-motion`.
- Suite test baru `tests/stage14-6-product-filter-dropdown.test.js` (`4` tes menyeluruh) dan pembaruan assertion Stage 14.4 yang digantikan pada `tests/stage14-4-multi-product-workspace.test.js`.

### Di Luar Cakupan (Tidak Dilakukan)
- Tidak mengubah sidebar Workspace (`All Projects`, `Recent`, `Trash`) atau pohon `Folders`.
- Tidak menambahkan navigasi produk di sidebar.
- Tidak mengubah dropdown **`+ Create`** dari Stage 14.5.
- Tidak mengubah branding **HF Studio** pada `/admin/*`.
- Tidak mengubah editor `/files/frame/:uuid`, identitas `documents.metadata_json.product`, validasi ketersediaan produk backend, skema SQLite, maupun migrasi historis `0000`–`0003`.
- Tidak memulai Stage 15 (*Prototyping*).

---

## 3. Product Filter Dropdown Contents & Order

| Urutan | Label | `data-product-filter` | Query `product` | Status Filter | Ikon / Aset |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | **All Projects** | `all` | *(dihapus dari URL)* | Selectable | Ikon monoline grid |
| 2 | **HF Frame** | `frame` | `product=frame` | Selectable | Logo aktual `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` |
| 3 | **HF Cut** — *Coming Soon* | `cut` | `product=cut` | Selectable *(hanya filter; pembuatan tetap diblokir)* | Ikon monoline film |
| 4 | **HF Deck** — *Coming Soon* | `deck` | `product=deck` | Selectable *(hanya filter; pembuatan tetap diblokir)* | Ikon monoline slide |
| 5 | **HF Sketch** — *Coming Soon* | `sketch` | `product=sketch` | Selectable *(hanya filter; pembuatan tetap diblokir)* | Ikon monoline pena/kuas |
| 6 | **HF Doc** — *Coming Soon* | `doc` | `product=doc` | Selectable *(hanya filter; pembuatan tetap diblokir)* | Ikon monoline dokumen |

*Catatan aksesibilitas teks:* Untuk produk *Coming Soon*, tanda pisah `<span class="sr-only"> — </span>Coming Soon` disertakan agar pembaca layar mengumumkan misalnya `"HF Cut — Coming Soon"` tanpa mengganggu tampilan visual badge di sisi kanan.

---

## 4. URL & Filter Behavior

Setiap opsi dropdown adalah elemen tautan nyata `<a role="menuitem" href="...">` yang dibangun melalui `buildWorkspaceUrl({ product: opt.id })` (`URLSearchParams`):

- **All Projects**: `/files?layout=grid&sort=name-asc`
- **HF Frame**: `/files?product=frame&layout=grid&sort=name-asc`
- **HF Cut**: `/files?product=cut&layout=grid&sort=name-asc`
- **HF Deck**: `/files?product=deck&layout=grid&sort=name-asc`
- **HF Sketch**: `/files?product=sketch&layout=grid&sort=name-asc`
- **HF Doc**: `/files?product=doc&layout=grid&sort=name-asc`

Parameter yang dipertahankan saat berpindah filter:
- `layout` (`grid` atau `list`)
- `sort` (opsi sort aktif, mis. `name-asc`, `name-desc`, `created-desc`, `updated-desc`)
- `q` (kata kunci pencarian aktif jika ada)

Karena navigasi berbasis URL SSR nyata:
- Membuka langsung URL dengan query parameter langsung menampilkan label aktif dan ikon produk yang sesuai pada trigger.
- Refresh browser mempertahankan filter, sort, layout, dan pencarian.
- Navigasi browser kembali/maju bekerja alami melalui riwayat browser.

---

## 5. Accessibility & Interaction

Menggunakan langsung controller global `apps/web/public/js/components/dropdown.js`:
- **Trigger**: `<button type="button" class="ws-product-filter-trigger" aria-expanded="false" aria-haspopup="menu" aria-controls="dropdown-menu-workspace-product-filter" aria-label="Filter projects by product: ...">`
- **Menu**: `role="menu"`, `aria-label="Filter projects by product"`, `hidden` saat tertutup; item aktif memiliki `is-active`, `aria-current="true"`, dan ikon centang di sisi kiri.
- **Klik trigger**: toggle buka/tutup menu.
- **Klik di luar**: menutup dropdown melalui listener global `pointerdown`.
- **Keyboard**: `ArrowDown`, `ArrowUp`, `Home`, `End` menavigasi seluruh 6 opsi (termasuk *Coming Soon* karena tidak disabled); `Enter` / `Space` mengaktifkan tautan aktif; `Escape` menutup menu dan mengembalikan fokus ke trigger; `Tab` menutup menu.
- **Saling eksklusif**: membuka **Product Filter** otomatis menutup **`+ Create`**, **Alphabetical**, **Account Dropdown**, dan menu konteks lainnya (begitu pula sebaliknya).
- **Viewport collision**: `positionFloatingOverlay()` / `computeFloatingPosition()` mengaktifkan `is-fixed`, auto-flip ke atas bila ruang bawah sempit, membatasi `maxHeight` dengan `overflow-y: auto`, dan menjaga menu tetap di dalam viewport.

---

## 6. Visual & Responsive Design

- Gaya sekunder **UI3 dark-neutral** konsisten dengan `.ws-sort-trigger` (`--hf-fig-bg-input: #232323`, border `--hf-fig-border-default`, focus ring `--hf-fig-focus-ring`, hover `--hf-fig-bg-hover`), berbeda secara jelas dari tombol biru primer `+ Create` (`--hf-fig-accent`).
- Aturan responsif pada `apps/web/public/css/site.css`:
  - **1440px (Desktop)**: `.ws-controls-group` `flex-wrap: nowrap`, seluruh kontrol `[Product Filter ▼] [Alphabetical ▼] [Grid] [List]` tampil satu baris rapi.
  - **1024px (Laptop)**: Hint di kiri mengecil dengan `ellipsis` bila perlu agar baris toolbar tetap ringkas tanpa horizontal overflow.
  - **768px (Tablet)**: `.ws-toolbar-left` berada di atas dan `.ws-controls-group` mengambil lebar penuh dengan `flex-wrap: wrap` rapi.
  - **430px & 360px (Mobile)**: Trigger Product Filter dan Sort fleksibel mengisi ruang (`flex: 1 1 140px` / `132px`) tanpa keluar viewport, sakelar Grid/List tetap dapat diakses, menu dibatasi `calc(100vw - 16px)`.
  - **`prefers-reduced-motion: reduce`**: menonaktifkan transisi trigger.

---

## 7. Modified & Created Files

- `apps/web/routes/webRoutes.js` *(menambahkan `isComingSoonRoute`, mempertahankan daftar proyek hasil filter pada `/files?product=<soonId>`, dan menyembunyikan folder tidak relevan saat memfilter produk Coming Soon)*
- `apps/web/views/pages/files.ejs` *(menghapus `ws-product-filter-bar`, menambahkan dropdown `workspace-product-filter` di sebelah kiri `workspace-sort` dan `.ws-layout-switch`, mempertahankan `layout`/`sort`/`q`, dan menyesuaikan empty state filter Coming Soon)*
- `apps/web/public/css/site.css` *(menghapus CSS bar horizontal usang, menambahkan gaya UI3 dark-neutral `.ws-product-filter-*` dan aturan responsif `1024px`/`768px`/`480px`/`360px` + `prefers-reduced-motion`)*
- `tests/stage14-6-product-filter-dropdown.test.js` *(baru — 4 tes unit & integrasi Stage 14.6)*
- `tests/stage14-4-multi-product-workspace.test.js` *(memperbarui 2 kelompok assertion yang sengaja digantikan oleh Stage 14.6)*

---

## 8. Verification Results

### Automated Tests, Build, Lint & Database

| Pemeriksaan | Hasil Aktual | Status |
| :--- | :--- | :--- |
| `npm test` (initial full run) | `231/232` passed (`228/228` tes sebelumnya lulus; `1` kegagalan baru di `stage14-6` karena helper belum mengimpor `getDatabase()` dan kolom INSERT `documents` belum sesuai skema aktual) | `FIXED` |
| `node --test tests/stage14-6-product-filter-dropdown.test.js tests/stage14-5-workspace-create-admin.test.js tests/stage14-4-multi-product-workspace.test.js` (after fix) | **`13/13` passed**, `0` fail (`4046.984409ms`) | `PASS` |
| `npm test` (clean full suite after fix) | **`232/232` passed**, `0` fail, `0` cancelled, `0` skipped (`32237.52481ms`) | `PASS` |
| `compile_applet` | `Build succeeded - the applet is compiled` | `PASS` |
| `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 185 JavaScript modules.` | `PASS` |
| `npm run db:check` | `healthy: true`, `SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `users: 1`, `documents: 3`, `pages: 3`, `audit_logs: 6`, `user_sessions: 1`, `jsonChecks invalidCount: 0` | `PASS` |
| `npx drizzle-kit check` | `Everything's fine` | `PASS` |
| Inline CSP Audit (`files.ejs`) | Nol inline `style=` maupun `on*=` | `PASS` |

### Live HTTP Checks (Port `3000`, setelah `restart_dev_server`)

| Endpoint | HTTP Status | Header / Redirect | Status |
| :--- | :---: | :--- | :---: |
| `GET /api/health` | `200` | `csp=yes` | `PASS` |
| `GET /` | `200` | `cc=no-store`, `csp=yes` | `PASS` |
| `GET /login` | `200` | `cc=no-store`, `csp=yes` | `PASS` |
| `GET /assets/hf-studio-logo.png` | `200` | `cc=public, max-age=0`, `csp=yes` | `PASS` |
| `GET /assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | `200` | `cc=public, max-age=0`, `csp=yes` | `PASS` |
| `GET /files` *(unauth)* | `302` | `loc=/login?next=%2Ffiles#`, `cc=no-store`, `csp=yes` | `PASS` |
| `GET /files?product={frame,cut,deck,sketch,doc}&layout=grid&sort=name-asc` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%3Fproduct%3D...#`, `cc=no-store`, `csp=yes` | `PASS` |
| `GET /files/{frame,cut,deck,sketch,doc}/` *(unauth)* | `302` | `loc=/login?next=%2Ffiles%2F<prod>%2F#`, `cc=no-store`, `csp=yes` | `PASS` |
| `GET /files/recent`, `/files/trash`, `/admin` *(unauth)* | `302` | `loc=/login?next=...#`, `cc=no-store`, `csp=yes` | `PASS` |

---

## 9. Manual Visual Verification & Known Limitations

**`Manual Visual Verification Pending — browser tooling unavailable (`NO_HEADLESS_BROWSER`).`**

Checklist verifikasi manual oleh pemilik proyek pada `1440px`, `1024px`, `768px`, `430px`, dan `360px`:
- [ ] Bar navigasi produk horizontal tidak lagi muncul di atas toolbar `/files`.
- [ ] Toolbar menampilkan satu baris `[Product Filter ▼] [Alphabetical ▼] [Grid] [List]` pada desktop (`1440px`, `1024px`) dan wrap rapi tanpa horizontal overflow pada `768px`, `430px`, dan `360px`.
- [ ] Trigger Product Filter tampil netral gelap (berbeda dari tombol biru `+ Create`) dan memperlihatkan ikon + label filter aktif.
- [ ] Menu membuka/menutup via klik, klik luar, `Escape`, `ArrowUp`/`ArrowDown`, `Enter`/`Space`, tanpa clipping viewport, dan tidak konflik dengan `+ Create` atau `Alphabetical`.
- [ ] Seluruh 6 opsi (`All Projects`, `HF Frame`, `HF Cut`, `HF Deck`, `HF Sketch`, `HF Doc`) tampil berurutan dengan logo aktual HF Frame dan badge `Coming Soon` pada 4 produk lainnya.
- [ ] Berpindah filter mempertahankan `layout`, `sort`, dan `q`; refresh & browser back/forward menampilkan hasil yang sesuai.

Keterbatasan yang diketahui:
- Verifikasi visual browser nyata dan pengujian klik interaktif langsung di browser belum dapat dijalankan otomatis karena container tidak menyediakan Chromium/Playwright (`NO_HEADLESS_BROWSER`).
- Tombol `+ Create` di header `/files` tetap dapat membuat proyek **HF Frame** dan **Folder** meskipun filter sedang diarahkan ke produk *Coming Soon* (opsi produk *Coming Soon* tetap nonaktif di dalam `+ Create` dan diblokir backend dengan `400 PRODUCT_NOT_AVAILABLE`).

---

## 10. Acceptance & Final Status

- **Stage 14.3:** `Implementation Complete — Manual Visual Verification Pending`
- **Stage 14.4:** `Implementation Complete — Manual Visual Verification Pending`
- **Stage 14.5:** `Implementation Complete — Manual Visual Verification Pending`
- **Stage 14.6:** **`Implementation Complete — Manual Visual Verification Pending`** *(bukan `Approved`)*
- **Stage 15 — Prototyping:** `Planned — belum dimulai`
