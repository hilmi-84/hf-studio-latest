# STAGE 14.3 — HF STUDIO FOUNDATION & FULL REBRANDING

> **Status:** `Approved`  
> **Version target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Dependencies:** Stage 14 (`Approved`), Stage 14.1 (`Approved`), Stage 14.2 (`Ready for Review`)  
> **Stage berikutnya:** Stage 15 (`Planned — belum dimulai`)  
> **Automated Tests:** `219/219 PASS` (`0` fail, `0` cancelled, `0` skipped)  
> **Manual Browser Visual Inspection:** `PENDING` (`NO_HEADLESS_BROWSER` — Chromium/Playwright tidak tersedia di kontainer)

---

## 1. Stage Overview & Objectives

Stage 14.3 memisahkan identitas platform payung (**HF Studio**) dari aplikasi editor desain (**HF Frame**, sebelumnya **HF Fig**), memigrasikan route kanonik editor, menyelesaikan rebranding identifier internal serta database aktif secara aman tanpa kehilangan data, dan menyempurnakan desain serta copywriting landing page publik `/` agar bebas dari elemen dekoratif generik (*anti-AI-slop*).

Tujuan utama Stage 14.3:
1. Menetapkan hierarki merek resmi: **HF Studio** (umbrella platform & homepage `/`) dan **HF Frame** (design editor).
2. Memisahkan aset logo HF Studio dari aset logo HF Frame.
3. Memigrasikan route kanonik editor dari `/files/design/:uuid` menjadi `/files/frame/:uuid` dengan redirect kompatibilitas `302` untuk route lama.
4. Memigrasikan database aktif dari `storage/hf-fig.db` ke `storage/hf-studio.db` lengkap dengan backup terverifikasi, SHA-256, perbandingan row count & row-content hash, pengarsipan database lama, dan prosedur rollback.
5. Memigrasikan environment variables ke prefix `HF_STUDIO_*` dan identifier internal utama ke `hf-studio` / `hf-frame` dengan menjaga kompatibilitas yang disengaja.
6. Mendesain ulang dan merapikan copywriting/metadata landing page publik `/` dengan arah visual dark-neutral yang terkendali dan jujur terhadap fitur yang sudah diimplementasikan.

---

## 2. Scope & Deliverables

### Masuk dalam Cakupan
- Rebranding platform publik `/` ke **HF Studio** dan seluruh editor/workspace/auth/admin ke **HF Frame**.
- Pembuatan logo terpisah untuk HF Studio (`/assets/hf-studio-logo.png`) sambil mempertahankan logo HF Frame (`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`).
- Migrasi route kanonik `/files/design/:uuid` → `/files/frame/:uuid` + redirect `302` kompatibilitas `/files/design/:uuid` dan `/files/project/:slug` (workspace `/files` tetap tidak berubah).
- Migrasi database aktif `storage/hf-fig.db` → `storage/hf-studio.db` (online `.backup()`, manifest SHA-256, verifikasi row count & row-content hash, arsip DB lama ke `storage/backups/legacy-hf-fig-db/`).
- Migrasi environment variables (`HF_STUDIO_*` + legacy fallback `HF_FIG_*` / `FIGMI_DB_PATH`).
- Migrasi identifier internal utama (package name, health payload, cookies, origin internal, backup/quarantine manifest, log prefixes, SSR bootstrap script IDs, dan menu action `about-hf-frame`).
- Redesign landing page `/` (visual dark-neutral, showcase 4-tab, suite index, specification sheet, anti-AI-slop cleanup) serta penyempurnaan copywriting & `metaDescription`.
- Pembaruan regression & feature tests sehingga seluruh suite (`219/219`) lulus.

### Di Luar Cakupan (Tidak Dilakukan)
- Tidak ada implementasi produk masa depan (`HF Deck`, `HF Sketch`, `HF Doc`, `HF Cut`).
- Tidak ada perubahan fungsionalitas editor desain maupun penambahan fitur Stage 15 (*Prototyping*).
- Tidak ada modifikasi, penghapusan, atau reset terhadap file migrasi historis Drizzle (`database/migrations/0000`–`0003`).
- Tidak ada perubahan skema SQLite (`appliedMigrationCount === 4`).
- Tidak ada inspeksi visual browser manual (status tetap `PENDING`).

---

## 3. Product Branding Hierarchy

| Merek | Peran | Status | Cakupan |
| :--- | :--- | :--- | :--- |
| **HF Studio** | Umbrella platform & public brand | Active (platform shell & `/`) | Landing page publik `/`, metadata platform, health endpoint (`app: 'hf-studio'`), cookies (`hf_studio_*`), database (`hf-studio.db`), env vars (`HF_STUDIO_*`) |
| **HF Frame** | Design editor (sebelumnya **HF Fig**) | **Available now** | Editor `/files/frame/:uuid`, workspace `/files`, auth/admin UI, SSR bootstrap IDs (`hf-frame-*`), menu action `about-hf-frame` |
| **HF Deck** | Presentasi dan slide creation | **Coming soon** *(belum diimplementasikan)* | Tercantum di Platform Suite landing page saja |
| **HF Sketch** | Digital drawing dan painting | **Coming soon** *(belum diimplementasikan)* | Tercantum di Platform Suite landing page saja |
| **HF Doc** | Notes dan documents | **Coming soon** *(belum diimplementasikan)* | Tercantum di Platform Suite landing page saja |
| **HF Cut** | Video editing | **Coming soon** *(belum diimplementasikan)* | Tercantum di Platform Suite landing page saja |

Hanya **HF Frame** yang tersedia dan berfungsi saat ini. Keempat produk lain secara eksplisit diberi label **`Coming soon`** dan tidak boleh direpresentasikan sebagai aplikasi yang sudah diimplementasikan.

---

## 4. Logo & Asset Paths

HF Studio dan HF Frame menggunakan dua aset logo yang sepenuhnya terpisah:

| Brand | Served URL | Filesystem Path | Format & Ukuran | Keterangan |
| :--- | :--- | :--- | :--- | :--- |
| **HF Studio** | `/assets/hf-studio-logo.png` | `public/assets/hf-studio-logo.png` | PNG RGBA transparan, `1024×1024`, `494,198` bytes | Disalin dari `public/assets/aistudio/image_2417171a.png`; dipakai di header/footer/metadata landing page `/` |
| **HF Frame** | `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | `public/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` | PNG, `1254×1254`, `476,620` bytes | Dipertahankan terpisah sebagai logo editor HF Frame (topbar, workspace, auth, admin, dan preview HF Frame pada `/`) |

> **Catatan path filesystem:** Express melayani URL `/assets` dari direktori root `public/assets/` (bukan `apps/web/public/assets/` yang hanya berisi `.gitkeep`). Dokumentasi ini mencatat path aktual terverifikasi `public/assets/hf-studio-logo.png`.

---

## 5. Database Migration (`storage/hf-fig.db` → `storage/hf-studio.db`)

Migrasi nama file database dilakukan menggunakan online backup SQLite (mencakup WAL frames) tanpa menyentuh file migrasi Drizzle historis (`0000`–`0003`) maupun skema aplikasi:

- **Database aktif baru:** `/app/applet/storage/hf-studio.db` (`SQLite 3.54.1`, `journal_mode = WAL`, `foreign_keys = ON`).
- **Pre-migration online backup:** `/app/applet/storage/backups/hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db`
  - **Manifest:** `/app/applet/storage/backups/hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db.manifest.json`
  - **Format manifest:** `hf-studio-db-backup-v1`
  - **Size:** `188,416` bytes
  - **SHA-256:** `c10994910fed871ed44e080c63f81548f3710dd326af111b5dc8d0610bc270bb`
  - **Created at:** `2026-12-28T17:36:58.525Z`
- **Arsip database lama:** File `hf-fig.db`, `hf-fig.db-wal`, dan `hf-fig.db-shm` dipindahkan dengan aman ke `storage/backups/legacy-hf-fig-db/` (tidak dihapus permanen).

### Verifikasi Row Counts & Row-Content Hashes
Seluruh row counts dan SHA-256 row-content hashes diverifikasi identik di antara sumber `storage/hf-fig.db`, pre-migration backup, dan database aktif baru `storage/hf-studio.db`:

| Tabel | Row Count | Status Verifikasi |
| :--- | :--- | :--- |
| `__drizzle_migrations` | `4` | Exact match (count + row-content SHA-256) |
| `assets` | `0` | Exact match (count + row-content SHA-256) |
| `audit_logs` | `2` | Exact match (count + row-content SHA-256) |
| `documents` | `1` | Exact match (count + row-content SHA-256) |
| `folders` | `0` | Exact match (count + row-content SHA-256) |
| `pages` | `1` | Exact match (count + row-content SHA-256) |
| `user_sessions` | `0` | Exact match (count + row-content SHA-256) |
| `users` | `1` | Exact match (count + row-content SHA-256) |

### Record Inti yang Diverifikasi Utuh
- **Admin user:** `hfplays` (`usr_9516964d-5459-45cc-9597-e08479857ef6`, `contact@hfplays.com`)
- **Document:** `doc_020601ab-e706-408f-bf94-01b6ddd4c708` (`title: "Untitled"`, `revision: 1`, `is_trashed: 0`)
- **Page:** `page_aecfbb08-4c1e-4781-8166-3cef9f0f19b6` (`name: "Page 1"`)

### Rollback Procedure
Jika rollback ke database legacy diperlukan:
1. Hentikan server aplikasi agar tidak ada koneksi WAL aktif ke `storage/hf-studio.db`.
2. Pindahkan kembali file `storage/backups/legacy-hf-fig-db/hf-fig.db`, `hf-fig.db-wal`, dan `hf-fig.db-shm` ke direktori `storage/`.
3. Set environment variable `HF_FIG_DB_PATH=./storage/hf-fig.db` (atau set `HF_STUDIO_DB_PATH=./storage/hf-fig.db`).
4. Jalankan `npm run db:check` dan restart server; verifikasi `/api/health` melaporkan `connected: true` dan `appliedMigrations: 4`.

*(Catatan: Untuk memulihkan kondisi persis dari pre-migration backup terverifikasi, gunakan `node scripts/db-maintenance.js restore storage/backups/hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db storage/hf-studio.db --confirm-restore`.)*

---

## 6. Environment Variable Migration

Dikonfigurasi di `.env.example`, `apps/server/src/config/env.js`, dan `drizzle.config.js`:

| Variabel Utama Baru (`HF_STUDIO_*`) | Fallback Kompatibilitas Legacy | Default |
| :--- | :--- | :--- |
| `HF_STUDIO_DB_PATH` | `HF_FIG_DB_PATH`, `FIGMI_DB_PATH` | `./storage/hf-studio.db` |
| `HF_STUDIO_STORAGE_DIR` | `HF_FIG_STORAGE_DIR` | `./storage` |
| `HF_STUDIO_BOOTSTRAP_SECRET` | `HF_FIG_BOOTSTRAP_SECRET` | `""` |
| `HF_STUDIO_SESSION_TTL_HOURS` | `HF_FIG_SESSION_TTL_HOURS` | `168` |
| `HF_STUDIO_TRUST_PROXY` | `HF_FIG_TRUST_PROXY` | `false` |
| `HF_STUDIO_COOKIE_SECURE` | `HF_FIG_COOKIE_SECURE` | `null` |

Urutan prioritas selalu memilih `HF_STUDIO_*` terlebih dahulu dan hanya membaca fallback legacy jika variabel utama belum diset.

---

## 7. Internal Identifier Migration

### Dimigrasikan ke HF Studio
- **`package.json`**: `"name": "hf-studio"`, `"description": "HF Studio — Creative workspace platform featuring HF Frame"`.
- **Health endpoint** (`apps/server/src/services/workspaceService.js`): `app: 'hf-studio'`.
- **Cookies** (`apps/server/src/middleware/auth.js`): `hf_studio_sid`, `hf_studio_csrf`, `hf_studio_ws_layout`.
- **Internal URL parser origin** (`auth.js`, `webRoutes.js`): `http://hf-studio.internal`.
- **Backup & quarantine manifests** (`apps/server/src/database/maintenance.js`): `hf-studio-db-backup-v1`, penamaan file backup `hf-studio-*.db`, `hf-studio-storage-quarantine-v1`.
- **Server log prefixes**: `[HF Studio Storage Cleanup]`, `[HF Studio SSR Workspace Error/Fallback]`, `HF Studio SQLite migrations complete`, `HF Studio Express server listening`.

### Dimigrasikan ke HF Frame
- **Topbar menu action** (`topbar.ejs`, `toolbar.js`): `about-hf-frame` (`About HF Frame`).
- **SSR bootstrap script ID** (`pages/index.ejs`, `state.js`): `hf-frame-initial-document`.
- **Project metadata script ID** (`pages/index.ejs`, `autosave.js`, `thumbnailGenerator.js`, `toolbar.js`, `graphicsInspector.js`): `hf-frame-project-meta`.

### Compatibility Exceptions (Sengaja Dipertahankan)
- **CSS classes & custom properties:** `.hf-fig-*` dan `--hf-fig-*` dipertahankan untuk menghindari regresi styling global di editor, workspace, dan admin.
- **Workspace package names:** `@hf-fig/*` di `apps/*/package.json` dan `packages/*/src/index.js` dipertahankan agar kompatibilitas impor monorepo tetap stabil.
- **Historical Drizzle migrations:** `database/migrations/0000`–`0003` tidak diubah demi integritas histori skema.
- **Historical backups:** File backup lama di `storage/backups/` (termasuk pre-Stage-11 & pre-Stage-14.3 serta `storage/backups/legacy-hf-fig-db/`) dipertahankan utuh.
- **Env var fallbacks:** `HF_FIG_*` dan `FIGMI_DB_PATH` dipertahankan sementara di belakang `HF_STUDIO_*`.
- **`metadata.json`:** Dipertahankan sesuai kebijakan platform AI Studio (*never rename `metadata.json`*).

---

## 8. Route Migration

| Route | Perilaku | Status |
| :--- | :--- | :--- |
| **`/files/frame/:uuid`** | Route kanonik editor HF Frame (mempertahankan UUID & query params seperti `?from=`) | **Canonical** |
| **`/files/design/:uuid`** | Backward-compatible redirect `302` ke `/files/frame/:uuid` (dengan auth, ownership, trash checks, normalisasi UUID uppercase, sanitasi `?from=`, anti-loop) | **Legacy Redirect** |
| **`/files/project/:slug`** | Backward-compatible redirect `302` ke `/files/frame/:uuid` (mempertahankan sanitasi `?from=` & fragment-safe `#`) | **Legacy Redirect** |
| **`/files`** *(dan `/files/recent`, `/files/folder/:uuid`, `/files/trash`)* | Workspace manajemen file tetap tidak berubah | **Unchanged** |

Catatan: Permintaan unauthenticated ke `/files/design/:uuid` maupun `/files/frame/:uuid` diarahkan `302` ke `/login?next=<encoded-path>#`.

---

## 9. Landing-Page Redesign (`/` — Anti-AI-Slop Refinement)

- **Template, Style & Script:** `apps/web/views/pages/landing.ejs` (`data-stage="STAGE-14.3"`), `apps/web/public/css/landing.css`, dan `apps/web/public/js/pages/landing.js`.
- **Visual Direction:** Palet dark-neutral terkendali (`#0c0d10` / `#111318` / `#171920`), border hairline, satu aksen fungsional `#0d99ff`, tanpa efek dekoratif berlebihan.
- **Layout & Section Structure:**
  1. Strict 3-zone top bar (`HF Studio` + 4 link: `Showcase`, `Capabilities`, `Workflow`, `Architecture` + `Log In`) dengan mobile drawer aksesibel.
  2. Editorial Hero + diagram skematik sederhana layout editor HF Frame (`#hero-heading`).
  3. 4-tab Product Showcase bergaris bawah (`#showcase`): `Workspace`, `Canvas and shapes`, `Inspector`, `File explorer`.
  4. 2-column numbered Capabilities ledger (`#capabilities`, `01`–`06`).
  5. Open 4-column Workflow strip (`#workflow`).
  6. Platform Suite index (`#vision`): `HF Frame` (`Available now`) dan `HF Deck`, `HF Sketch`, `HF Doc`, `HF Cut` (`Coming soon`).
  7. Split Self-Hosted Architecture spec sheet (`#architecture` / `#deployment`: `HF_STUDIO_DB_PATH`, `HF_STUDIO_STORAGE_DIR`, `/files/frame/:id`).
  8. Closing CTA tenang dan footer dengan logo HF Studio terpisah.
- **Anti-AI-Slop Removals:** Menghapus glowing blue/purple gradient blobs (`lp-hero-glow`), gradient headline text, static pill chips (`lp-status-chip`), repeated icon-on-top card grids, label fiktif `Agent` / `Prototype` dari preview HF Frame, serta menyederhanakan `landing.js` dengan menghapus scroll-reveal `opacity: 0` sehingga konten tampil instan saat dimuat.
- **Responsive Intent:** Layout dan breakpoint responsif disiapkan di `landing.css` untuk desktop, tablet, dan mobile (verifikasi visual aktual masih **pending**).

---

## 10. Copywriting & Metadata Refinement

- **`title`:** `HF Studio — Creative Workspace Platform`
- **`ogSiteName`:** `HF Studio`
- **`brandImage`:** `/assets/hf-studio-logo.png`
- **`metaDescription` (`apps/server/src/controllers/authController.js`):**
  > `"HF Studio is a creative workspace platform. HF Frame is its first available application, built for vector and interface design."`
- Seluruh copy landing page dirapikan menjadi pernyataan faktual yang membedakan kemampuan **HF Frame** saat ini dari produk suite **Coming soon** tanpa klaim pemasaran berlebihan.

---

## 11. Modified Files (Grouped by Area)

### Asset
- `public/assets/hf-studio-logo.png` *(new — disalin dari `public/assets/aistudio/image_2417171a.png`)*

### Database & Config
- `.env.example`
- `drizzle.config.js`
- `package.json`
- `apps/server/src/config/env.js`
- `apps/server/src/database/maintenance.js`
- `apps/server/src/database/migrate.js`
- `apps/server/src/index.js`

### Server & Routing
- `apps/server/src/services/workspaceService.js`
- `apps/server/src/services/projectService.js`
- `apps/server/src/services/thumbnailService.js`
- `apps/server/src/middleware/auth.js`
- `apps/server/src/middleware/rateLimit.js`
- `apps/server/src/middleware/errorHandler.js`
- `apps/server/src/controllers/authController.js`
- `apps/server/src/controllers/adminController.js`
- `apps/web/routes/webRoutes.js`

### Views, Styles & Client JS
- `apps/web/views/layouts/head.ejs`
- `apps/web/views/pages/landing.ejs`
- `apps/web/views/pages/index.ejs`
- `apps/web/views/pages/files.ejs`
- `apps/web/views/pages/login.ejs`
- `apps/web/views/pages/setup.ejs`
- `apps/web/views/pages/admin-users.ejs`
- `apps/web/views/pages/not-found.ejs`
- `apps/web/views/partials/topbar.ejs`
- `apps/web/views/partials/workspace-sidebar.ejs`
- `apps/web/views/partials/admin-sidebar.ejs`
- `apps/web/views/partials/left-sidebar.ejs`
- `apps/web/views/partials/canvas-viewport.ejs`
- `apps/web/public/css/landing.css`
- `apps/web/public/js/pages/landing.js`
- `apps/web/public/js/pages/files.js`
- `apps/web/public/js/components/workspaceSearch.js`
- `apps/web/public/js/components/toolbar.js`
- `apps/web/public/js/components/graphicsInspector.js`
- `apps/web/public/js/core/autosave.js`
- `apps/web/public/js/core/state.js`
- `apps/web/public/js/core/thumbnailGenerator.js`

### Tests
- `tests/stage10-11-landing-page.test.js`
- `tests/app-regression.test.js`
- `tests/stage10-5-auth-admin.test.js`
- `tests/stage10-5-files-autosave.test.js`
- `tests/stage10-6-routing-identity.test.js`
- `tests/stage10-6-2-refresh-preserve.test.js`
- `tests/stage10-8-files-workspace.test.js`
- `tests/stage10-10-multiselect-url-identity.test.js`
- `tests/stage12-2-thumbnails.test.js`
- `tests/stage12-3-explorer-search-batch.test.js`
- `tests/stage12-file-management.test.js`
- `tests/stage13-bezier.test.js`
- `tests/stage13-image-fill.test.js`
- `tests/stage13-1-pen-tool-lifecycle.test.js`
- `tests/stage14-components.test.js`
- `tests/stage14-1-component-lifecycle.test.js`
- `tests/stage14-2-workspace-ux.test.js`
- `tests/navigation-toolbar.test.js`

---

## 12. Automated Verification Results

| Pemeriksaan | Hasil Aktual | Status |
| :--- | :--- | :--- |
| `npm test` (`node --test tests/*.test.js`) | **`219/219` passed**, `0` fail, `0` cancelled, `0` skipped (`28386.30401ms`) | `PASS` |
| `compile_applet` | `Build succeeded - the applet is compiled` | `PASS` |
| `lint_applet` (`node scripts/check-syntax.js`) | `Syntax verified for 181 JavaScript modules.` | `PASS` |
| `npm run db:check` | `healthy: true` pada `/app/applet/storage/hf-studio.db` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `assets: 0, audit_logs: 2, documents: 1, folders: 0, pages: 1, user_sessions: 0, users: 1`) | `PASS` |
| `npx drizzle-kit check` | `Everything's fine` | `PASS` |

---

## 13. Live HTTP Verification Results (Port `3000`)

| Endpoint | HTTP Status | Verifikasi Utama | Status |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | `200` | `status: "ok"`, `app: "hf-studio"`, `connected: true`, `appliedMigrations: 4`, `tableCount: 7`, `documentCount: 1` | `PASS` |
| `GET /` | `200` | Memuat `HF Studio`, `HF Frame`, `HF Deck`, `HF Sketch`, `HF Doc`, `HF Cut`, `HF_STUDIO_DB_PATH`, `/assets/hf-studio-logo.png`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`; nol kemunculan `HF_FIG_DB_PATH`, `HF Fig`, `lp-hero-glow`, `lp-status-chip` | `PASS` |
| `GET /login` | `200` | Mengirim cookie `hf_studio_csrf` (`HttpOnly`) | `PASS` |
| `HEAD /files/design/020601ab-e706-408f-bf94-01b6ddd4c708` | `302` | Redirect ke `/login?next=%2Ffiles%2Fdesign%2F020601ab-e706-408f-bf94-01b6ddd4c708#` | `PASS` |
| `HEAD /files/frame/020601ab-e706-408f-bf94-01b6ddd4c708` | `302` | Redirect ke `/login?next=%2Ffiles%2Fframe%2F020601ab-e706-408f-bf94-01b6ddd4c708#` | `PASS` |

---

## 14. Pending Manual Browser Visual Verification Checklist

Status: **`PENDING` — Belum Dilakukan** (headless Chromium/Playwright tidak tersedia di lingkungan kontainer).

### Desktop (`>= 1280px`)
- [ ] Header 3-zona tampil sejajar (`HF Studio` + logo terpisah di kiri, 4 link di tengah, `Log In` di kanan) tanpa wrap.
- [ ] Hero headline, copy, CTA, dan diagram skematik HF Frame terlihat langsung tanpa animasi tertahan/tersembunyi.
- [ ] Logo HF Studio (`/assets/hf-studio-logo.png`) dan logo HF Frame (`/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`) tampil tajam dan berbeda di posisinya masing-masing.
- [ ] Pergantian 4 tab Showcase (`Workspace`, `Canvas and shapes`, `Inspector`, `File explorer`) bekerja dengan klik dan keyboard tanpa pergeseran layout berlebihan.
- [ ] Section Capabilities (`01`–`06`), Workflow (4 kolom), Platform Suite (`HF Frame` `Available now`, 4 produk `Coming soon`), Architecture spec sheet, dan footer rapi dan terbaca kontrasnya.
- [ ] Login ke workspace `/files`, buka dokumen di `/files/frame/:uuid`, lalu uji redirect legacy `/files/design/:uuid` dan `/files/project/:slug` serta menu `About HF Frame`.
- [ ] Pastikan nol error di browser console dan nol pelanggaran CSP.

### Tablet (`768px` – `1024px`)
- [ ] Grid hero, showcase, capabilities, workflow, dan architecture beradaptasi tanpa overflow horizontal.
- [ ] Tab bar Showcase dan tombol CTA tetap mudah disentuh dan tidak terpotong.

### Mobile (`360px` – `430px`)
- [ ] Navigasi desktop digantikan tombol mobile drawer (`[data-lp-menu-toggle]`) yang dapat dibuka/tutup dengan klik & `Escape`.
- [ ] Semua section menumpuk vertikal dengan padding yang konsisten dan nol horizontal scroll.
- [ ] Diagram preview HF Frame tetap proporsional dan terbaca.

---

## 15. Known Limitations & Remaining Issues

- **Manual browser visual inspection belum dilakukan** karena keterbatasan kontainer (`NO_HEADLESS_BROWSER`). Stage belum dapat dinyatakan `Approved` sebelum checklist visual desktop/tablet/mobile dikonfirmasi.
- **Compatibility identifiers yang sengaja dipertahankan:** CSS classes/tokens `.hf-fig-*` / `--hf-fig-*`, package scope `@hf-fig/*`, fallback env vars `HF_FIG_*` / `FIGMI_DB_PATH`, dan `metadata.json` (aturan platform AI Studio).
- **Runtime Node.js:** Aktif pada `v22.24.0`; target `v26.15.1 LTS` masih berstatus `PENDING RUNTIME MIGRATION`.
- **Iframe preview refresh:** Tombol Refresh toolbar preview AI Studio memuat ulang `/` (bukan route aktif iframe); verifikasi refresh route perlu dilakukan di tab browser terpisah.

---

## 16. Acceptance Criteria & Checklist

- [x] Hierarki merek HF Studio (umbrella) dan HF Frame (editor) diterapkan konsisten; 4 produk lain ditandai `Coming soon`.
- [x] Aset logo HF Studio dan HF Frame terpisah dan terverifikasi.
- [x] Database aktif dimigrasikan ke `storage/hf-studio.db` dengan backup terverifikasi, SHA-256, kecocokan row count & row-content hash, arsip DB lama, dan rollback procedure.
- [x] Environment variables bermigrasi ke `HF_STUDIO_*` dengan fallback kompatibilitas.
- [x] Identifier internal utama bermigrasi ke `hf-studio` / `hf-frame` dengan daftar pengecualian terdokumentasi.
- [x] Route kanonik `/files/frame/:uuid` aktif dengan redirect kompatibilitas `/files/design/:uuid` & `/files/project/:slug`; `/files` tetap tidak berubah.
- [x] Landing page `/` didesain ulang (anti-AI-slop) dan copywriting/metadata diperbarui.
- [x] Seluruh tes otomatis (`219/219`), build, lint (`181` modul JS), `db:check`, `drizzle-kit check`, dan live HTTP checks lulus.
- [ ] Pemeriksaan visual browser manual (desktop, tablet, mobile) selesai dan dikonfirmasi oleh pemilik proyek.

---

## 17. Final Stage Status & Next-Stage Dependency

- **Stage 14.3 Status:** **`Implementation Complete — Manual Visual Verification Pending`** *(bukan `Approved` sampai pemeriksaan visual browser manual selesai)*.
- **Stage 15 — Prototyping:** **`Planned — belum dimulai`** (menunggu penyelesaian verifikasi visual dan persetujuan Stage 14.3).
