# STAGE 10.11 — Landing Page Redesign

- **Status**: `Ready for Review`
- **Actual `package.json` Version**: `0.12.0`
- **Dependency**: Stage 10.10 (`Approved`)
- **Date**: `2026-12-28`
- **Next Stage**: Stage 11 — Database & Persistence (`Planned` — belum dimulai)

## 1. Tujuan & Ruang Lingkup

Redesign menyeluruh terhadap halaman landing page publik HF Fig (`GET /`) agar memiliki identitas visual software desain profesional yang selaras dengan bahasa desain UI3 Dark HF Fig (`--hf-fig-*`), informatif, responsif, aksesibel, SEO-ready, dan bebas regresi terhadap autentikasi, RBAC, workspace, editor, maupun database.

Seluruh batasan arsitektur dipertahankan tanpa perubahan stack maupun dependency baru: Node.js, Express 4, EJS 7, HTML5, CSS3 murni, Vanilla JS ES Modules, SQLite, dan Drizzle ORM.

## 2. Audit Sebelum Implementasi

- **Route `GET /`**: `apps/web/routes/webRoutes.js:238` -> `renderLandingPage()` (`apps/server/src/controllers/authController.js`). Guest menerima `200 OK` (`Cache-Control: no-store`); user login redirect `302` ke `/files/recent#` (atau `/files/settings?forcePasswordChange=1#` bila wajib ganti password).
- **Template**: `apps/web/views/pages/landing.ejs` sebelumnya memakai 3-column grid generik dan belum memiliki showcase interaktif, workflow section, closing CTA, mobile navigation drawer, maupun copyright dinamis.
- **CSS & JS**: CSS landing sebelumnya menyatu di `apps/web/public/css/site.css` (ikut dimuat di semua halaman auth/workspace/admin). Belum ada JS khusus landing sehingga navigasi mobile hanya disembunyikan dengan `display: none`.
- **Aset**: Hanya `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` yang digunakan aktif di seluruh aplikasi; aset legacy lain di `public/assets/aistudio/` dibiarkan utuh.
- **Kontrak Uji & Keamanan**: Harus mempertahankan anchor `#capabilities`, `#architecture`, `#deployment` (`urlCleanup.js` + `stage10-6-1`/`stage10-6-2`), mengecualikan `urlCleanup.js` & `dropdownBootstrap.js` pada `/`, nol inline `style=` / `on*=`, nol referensi `"Figma"`, dan nol tautan `/register`.

## 3. Implementasi

### File Baru
- `apps/web/public/css/landing.css` — Stylesheet modular khusus landing page (`.lp-*`), diselaraskan dengan token `--hf-fig-*`, kontras tinggi, breakpoint `1120px` / `960px` / `768px` / `560px`, `overflow-x: clip`, `text-wrap: balance`, dan dukungan `prefers-reduced-motion`.
- `apps/web/public/js/pages/landing.js` — Progressive-enhancement ES Module khusus `/` untuk mobile navigation drawer (`aria-expanded`, `aria-controls`, `Escape`, click-outside, auto-close saat resize), showcase tabs (`role="tablist"`, Arrow/Home/End keyboard navigation), smooth anchor scrolling, dan subtle reveal via `IntersectionObserver`.
- `tests/stage10-11-landing-page.test.js` — Suite uji otomatis untuk guest render, SEO/OG/Twitter/JSON-LD, isolasi CSS/JS, anchor, dynamic copyright, hide `/setup` setelah admin bootstrap, authenticated `GET /` redirect, RBAC `/admin`, dan `prefers-reduced-motion`.

### File Diubah
- `apps/web/views/layouts/head.ejs` — Mendukung prop opsional `isLanding`, `metaDescription`, `ogType`, dan `structuredDataJson`; memuat `landing.css` + `landing.js` secara eksklusif di `/` sambil mengecualikan bundle workspace/editor/`urlCleanup.js`/`dropdownBootstrap.js`.
- `apps/web/views/pages/landing.ejs` — Redesign 6 section: (1) Hero + faithful UI3 Dark Editor Shell preview, (2) Interactive 4-tab Product Showcase (`Editor Workspace`, `Canvas & Shapes`, `Properties Inspector`, `Files Workspace`), (3) Asymmetric Bento Core Capabilities (`#capabilities`), (4) 4-step Workflow (`#workflow`), (5) Self-Hosted Foundation (`#architecture`, `#deployment`), (6) Closing CTA + Footer dengan tahun copyright dinamis.
- `apps/server/src/controllers/authController.js` — Mengirim `metaDescription`, `structuredDataJson` (`WebApplication` JSON-LD aman), dan `currentYear` ke `pages/landing`; logika redirect user login tidak berubah.
- `apps/web/public/css/site.css` — Menghapus aturan lama `.landing-*` yang sudah dipindahkan ke `landing.css`.
- `tests/stage10-6-routing-identity.test.js` — Menyesuaikan asersi headline hero dari `Precision vector and UI design` menjadi `Precision vector and interface design`.

## 4. Verifikasi & Database

- **Automated Tests (`npm test`)**: **`146/146` PASS (`0` fail, `0` cancelled, `0` skipped, `0` todo, `18949.72ms`)**.
- **Build & Lint**: `compile_applet` PASS, `lint_applet` PASS (`Syntax verified for 145 JavaScript modules.`).
- **Database Integrity**: `npx drizzle-kit check` PASS (`Everything's fine`), SQLite `PRAGMA integrity_check: 'ok'`, `PRAGMA foreign_key_check: []` (tanpa perubahan skema atau migrasi).
- **Live HTTP Verification (`localhost:3000`)**: `/` `200`, `/login` `200`, `/setup` `302` (admin sudah ada), `/api/health` `200`, `/static/css/landing.css` `200`, `/static/js/pages/landing.js` `200`, `/static/css/site.css` `200`, `/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png` `200`.
- **Browser Visual Verification**: `NOT PERFORMED` (`NO_HEADLESS_BROWSER` pada kontainer — verifikasi visual dilakukan melalui checklist Live Preview manual).
