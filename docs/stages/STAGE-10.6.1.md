# STAGE 10.6.1 — Persistent URL Fragment & Refresh Correction

**Target Version:** `v0.12.2`  
**Stage ID:** `STAGE-10.6.1`  
**Baseline:** `STAGE 10.6 — Routing & Project Identity Stabilization` (`v0.12.1`, **`Ready for Review`** — belum `Approved`)  
**Status:** **`Ready for Review`** *(Stage 10.6 tetap belum `Approved`; Stage 10.7 / Stage 11 belum dimulai)*  
**Date:** `2026-12-27`

---

## 1. Masalah

Setelah pengguna login dan melakukan refresh, browser masih dapat menampilkan URL `/files/recent#capabilities`, padahal halaman workspace tidak memiliki anchor `capabilities`.

---

## 2. Penyebab Pasti (Berdasarkan Audit Source Code & Standar HTTP)

Audit penuh terhadap seluruh file server, route, controller, middleware, view EJS, dan JavaScript client menunjukkan:
- String `#capabilities` hanya terdapat di **dua lokasi** pada landing page publik (`apps/web/views/pages/landing.ejs:12` dan `:115`).
- Tidak ada kode JavaScript yang menambahkan `#capabilities`, mengubah `location.hash`, maupun memanggil `history.pushState`/`replaceState` ke `#capabilities`.
- **Penyebab aktual** adalah **propagasi fragment pada HTTP redirect (RFC 9110 §15.4 / WHATWG Fetch Standard §4.4)**:
  1. Ketika browser berada di `/#capabilities` (atau `/login#capabilities` / `/files/recent#capabilities`) lalu mengirim request, fragment tidak dikirim ke server pada request line (`GET /`), tetapi tetap disimpan oleh browser.
  2. Sebelum perbaikan, server merespons `302 Found` dengan header `Location: /files/recent` (**tanpa fragment eksplisit**). Menurut standar Fetch/HTTP, ketika `Location` tidak memuat `#`, browser **wajib mewarisi fragment dari URL sebelumnya** sehingga URL berubah menjadi **`/files/recent#capabilities`**.
  3. Selain itu, jika URL `/files/recent#capabilities` sudah terlanjur tersimpan di address bar atau iframe preview dan pengguna menekan Refresh, server tidak pernah menerima `#capabilities` dalam request HTTP sehingga hanya sisi client yang dapat membersihkan fragment basi tersebut dari URL.

---

## 3. Perbaikan Dual-Layer

1. **Layer 1 — Server-side explicit empty fragment (`#`) pada HTTP redirect**:
   - Menambahkan helper `withEmptyFragment(targetUrl)` dan `redirectWithoutFragment(res, targetUrl, status = 302)` pada `apps/server/src/middleware/auth.js` (`Cache-Control: no-store` + `Location: <target>#`).
   - Diterapkan pada `renderLandingPage`, `renderSetupPage`, `renderLoginPage`, `handleLoginSubmit` (`apps/server/src/controllers/authController.js`), `requireAuth`, `requirePasswordChanged`, `requireAdmin` (`apps/server/src/middleware/auth.js`), serta canonical redirect slug legacy di `apps/web/routes/webRoutes.js`.
   - Sesuai WHATWG Fetch Standard §4.4, header `Location: /files/recent#` mengganti fragment yang diwarisi dengan fragment kosong (`""`) sehingga browser **tidak pernah** mewarisi `#capabilities`.
2. **Layer 2 — Client-side CSP-safe ES Module (`apps/web/public/js/core/urlCleanup.js`)**:
   - Dimuat melalui `apps/web/views/layouts/head.ejs` (`<script type="module" src="/static/js/core/urlCleanup.js"></script>`, patuh `script-src 'self'`) pada seluruh halaman non-landing (workspace, editor, settings, admin, login, setup, error).
   - Membersihkan fragment khusus landing (`#capabilities`, `#architecture`, `#deployment`) dan trailing `#` kosong via `history.replaceState(null, '', pathname + search)` sambil mempertahankan seluruh query parameter dan tidak menyentuh fragment kustom masa depan milik editor.
   - `apps/web/views/pages/landing.ejs` mengirim `allowLandingFragments: true` ke `head.ejs` sehingga anchor `#capabilities`, `#architecture`, dan `#deployment` tetap bekerja 100% di landing page publik.

### Perbandingan Header `Location`
| Alur Redirect | Sebelum (`v0.12.1`) | Sesudah (`v0.12.2`) | Hasil Resolusi dari `/#capabilities` |
| :--- | :--- | :--- | :--- |
| `GET /` (sudah login) | `Location: /files/recent` | `Location: /files/recent#` | Path `/files/recent`, `hash: ""` (dibersihkan menjadi `/files/recent`) |
| `GET /login` (sudah login, `next=/files/trash#capabilities`) | `Location: /files/trash` | `Location: /files/trash#` | Path `/files/trash`, `hash: ""` (dibersihkan menjadi `/files/trash`) |
| `POST /login` (default / `next=/files/recent#capabilities`) | `Location: /files/recent` | `Location: /files/recent#` | Path `/files/recent`, `hash: ""` (dibersihkan menjadi `/files/recent`) |
| `GET /setup` (admin sudah ada, login) | `Location: /files/recent` | `Location: /files/recent#` | Path `/files/recent`, `hash: ""` |
| `GET /files/recent` (belum login) | `Location: /login?next=%2Ffiles%2Frecent` | `Location: /login?next=%2Ffiles%2Frecent#` | Path `/login?next=%2Ffiles%2Frecent`, `hash: ""` |
| `GET /files/project/:legacySlug` | `Location: /files/project/<id>[?from=...]` | `Location: /files/project/<id>[?from=...]#` | Path kanonis `<id>`, `hash: ""` |

---

## 4. File yang Diubah / Ditambahkan

- **Baru**:
  - `apps/web/public/js/core/urlCleanup.js`
  - `tests/stage10-6-1-fragment-correction.test.js`
  - `docs/stages/STAGE-10.6.1.md`
- **Diubah**:
  - `apps/server/src/middleware/auth.js`
  - `apps/server/src/controllers/authController.js`
  - `apps/web/routes/webRoutes.js`
  - `apps/web/views/layouts/head.ejs`
  - `apps/web/views/pages/landing.ejs`
  - `tests/stage10-6-routing-identity.test.js`
  - `docs/{ROADMAP,DEVELOPMENT_LOG,CHANGELOG}.md`, `docs/FULL/MASTER-PROJECT-CONTEXT.md`

---

## 5. Verifikasi & Batasan

- **`npm test`**: **PASS (`102/102` subtests, `0` failed, `13162.36ms`)** — termasuk 3 suite baru di `tests/stage10-6-1-fragment-correction.test.js`.
- **`compile_applet`**: **PASS**.
- **`lint_applet`**: **PASS (`Syntax verified for 135 JavaScript modules.`)**.
- **`npx drizzle-kit check`**: **PASS (`Everything's fine`)** — nol perubahan skema.
- **Database (read-only)**:
  - `./storage/hf-fig.db`: `integrity: ok`, `fk: []`, `2` migrasi, `documents: 1` (`HF Project`, `doc_08ce88e1-a15a-4937-8375-773baf12058f`, `slug: untitled-49bbdd22`, `revision: 14`).
  - `./storage/hf-fig.db.stage10.bak`: `integrity: ok`, `fk: []`, `1` migrasi, `0` documents/pages/assets.
- **Belum dapat diverifikasi otomatis (`NO_HEADLESS_BROWSER`)**:
  - Tidak ada Playwright/Chromium di lingkungan kontainer, sehingga navigasi address bar browser nyata harus diverifikasi manual:
    1. Saat belum login, buka `/` lalu klik `Capabilities` → pastikan URL menjadi `/#capabilities` dan halaman bergulir ke section capabilities.
    2. Login di `/login` → pastikan URL akhir `/files/recent` tanpa `#capabilities` maupun trailing `#`.
    3. Buka langsung `/#capabilities` saat sudah login → pastikan langsung diarahkan ke `/files/recent` bersih.
    4. Tempel `#capabilities` secara manual ke `/files/recent`, `/files`, `/files/trash`, folder, dan editor lalu muat ulang → pastikan fragment langsung hilang dan refresh berikutnya tetap bersih.

---

## 6. Hasil Investigasi Regresi Refresh — Stage 10.6.2 (`v0.12.3`, `Ready for Review`)

- **Temuan audit source code & HTTP langsung**: **Tidak ada** regresi redirect pada server Express, middleware autentikasi/RBAC, catch-all route, maupun `urlCleanup.js`.
  - Seluruh 9 rute terautentikasi (`/files`, `/files/recent`, `/files/trash`, `/files/settings`, `/files/folder/:folderSlug`, `/files/project/:id`, `/files/project/:id?from=/files/recent`, `/admin`, `/admin/users`) mengembalikan **`200 OK`**, `Location: null`, dan `Cache-Control: no-store` pada direct GET maupun refresh berulang.
  - Satu-satunya rute yang mengarahkan ke `/files/recent#` adalah `GET /` untuk pengguna yang sudah login (sesuai desain Stage 10.6).
  - `urlCleanup.js` hanya menghapus fragment landing (`#capabilities`, `#architecture`, `#deployment`) atau trailing `#` kosong dengan mempertahankan `pathname` dan `search` secara utuh.
- **Akar masalah gejala di Google AI Studio**: Tombol **Refresh pada toolbar preview iframe Google AI Studio** memuat ulang atribut `src` awal iframe (`/`), bukan sub-URL hasil navigasi di dalam iframe lintas-origin. Karena `GET /` mengarahkan pengguna yang sudah login ke `/files/recent#` (yang dibersihkan menjadi `/files/recent` oleh `urlCleanup.js`), menekan tombol Refresh milik preview shell selalu tampak "kembali ke `/files/recent`".
- **Catatan rute folder**: Rute folder aktual aplikasi adalah `/files/folder/:folderSlug` (mengembalikan `200 OK` pada refresh; URL `/files/folder/:id` mengembalikan `404`, bukan redirect ke `/files/recent`).
- **Regression test baru**: `tests/stage10-6-2-refresh-preserve.test.js` (`105/105` test total PASS, `136` JS modules lint clean, `drizzle-kit check` PASS, SQLite `integrity: ok` / `fk: []`).

