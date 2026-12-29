# STAGE 10.7 — Account Dropdown & Global Dropdown Standardization

**Version:** `v0.13.0`  
**Stage ID:** `STAGE-10.7`  
**Baseline:** Stage 10.6, 10.6.1, and 10.6.2 (`v0.12.3`, **Approved** by user)  
**Status:** **`Ready for Review`**  
**Date:** `2026-12-27`  

## 1. Tujuan & Ruang Lingkup
1. Menyediakan **Account Dropdown** pada pemicu profil pengguna di sidebar workspace (`workspace-sidebar.ejs`) berisi **Account Settings** (`/files/settings`), **Admin Console** (`/admin`, khusus `currentUser.role === 'admin'`), separator, dan **Log Out** (`POST /logout` dengan `_csrf`).
2. Menstandarkan komponen **Menu Dropdown** dan **Custom Select Dropdown** (`role="combobox"` / `role="listbox"` / `role="option"`) di seluruh aplikasi HF Fig menggunakan design token `--hf-fig-*`, tanpa dropdown native browser untuk UI interaktif dan tanpa library UI eksternal.
3. Mempertahankan seluruh perilaku Stage 00–10.6.2, zero DB migration, zero perubahan `Node.js v22.24.0`, dan tidak memulai Stage 10.8 (Files Workspace UX) atau Stage 10.9 (Landing Page Redesign).

## 2. Temuan Audit Awal
- `apps/web/public/js/components/dropdown.js` hanya dimuat di editor (`toolbar.js`), hanya mendukung tombol `[data-menu-action]`, belum memiliki viewport clamping / flip-upward, belum memiliki capture-phase `pointerdown` dismissal, dan belum memiliki `destroy()` / deduplikasi listener global.
- `apps/web/views/components/dropdown.ejs` belum mendukung header profil akun, item tautan `<a href>`, atau item `<form method="POST">` dengan `_csrf`.
- `apps/web/views/partials/workspace-sidebar.ejs` merender `.ws-user-card` statis serta menduplikasi tautan `Account Settings`, `Admin Console`, dan `Sign Out` di `.ws-sidebar-footer`.
- Seluruh **15 elemen `<select>`** native ditemukan di aplikasi:
  - Inspector (3): `#prop-select-font-family`, `#prop-select-font-weight`, `#prop-select-text-transform`.
  - Files Workspace (5): `#new-project-folder`, `#new-project-template`, `sort` (`data-auto-submit-select`), `#create-folder-parent`, `#move-project-folder`.
  - Admin Pages (7): filter `role`, filter `status`, `#create-role`, `#detail-role`, `#detail-status`, `#delete-policy`, `#delete-reassign-user`.

## 3. Perubahan yang Diimplementasikan
- **`apps/web/public/css/components/dropdowns.css`**: Standarisasi visual berbasis token `--hf-fig-*` untuk `.dropdown-menu`, `.dropdown-menu.is-fixed`, `.ws-account-dropdown`, `.ws-account-trigger`, `.dropdown-profile-header`, `.menu-item-form`, dan `.hf-select` (`.hf-select--compact`, `.hf-select--site`, `.hf-select-native`, `.hf-select-trigger`, `.hf-select-listbox`, `.hf-select-option`, state `is-selected`, `is-highlighted`, `is-disabled`, `is-mixed`, `is-incompatible`, animasi ringan dengan `prefers-reduced-motion`).
- **`apps/web/views/components/dropdown.ejs`**: Mendukung `header`, `inlineChevron`, `wrapperClass`, `menuClass`, `triggerAvatar`, `triggerSubLabel`, `placement`, item tautan (`href`), item form (`formAction` + `method` + `csrfToken`), `danger`, dan `disabled` tanpa inline `style=` atau `on*=`.
- **`apps/web/public/js/components/dropdown.js`**:
  - `computeFloatingPosition()` & `positionFloatingOverlay()` (`position: fixed` viewport clamping, auto flip-upward, `maxHeight`).
  - Registri singleton global (mutual exclusivity antar menu dropdown & custom select, capture-phase `pointerdown` dismissal, integrasi `overlay:close-all`, deduplikasi listener, `destroy()` cleanup).
  - `initDropdowns()` mendukung `<button>`, `<a>`, dan `<form><button type="submit">`, navigasi keyboard penuh (`ArrowUp/Down`, `Home/End`, `Enter/Space`, `Escape` + `stopPropagation()` + restore focus, `Tab`), skip item disabled, serta update callback `onAction` saat dipanggil ulang.
  - `initCustomSelects()` & `syncCustomSelect()` secara progresif membungkus seluruh 15 `<select>` (`select.dark-select, select.site-select`) dengan UI custom sembari mempertahankan backing `<select>` di dalam form (submit native, `change` event, `MutationObserver`, type-ahead search, `Escape` tidak menutup modal induk, state `is-mixed`/`is-disabled`/`is-incompatible`, serta focus handoff dari `<label for="...">`).
- **`apps/web/public/js/core/dropdownBootstrap.js` & `apps/web/views/layouts/head.ejs`**: Bootstrap ES Module global CSP-safe pada seluruh halaman non-landing.
- **`apps/web/views/partials/workspace-sidebar.ejs`**: Mengganti `.ws-user-card` statis dan footer duplikat dengan Account Dropdown reusable (`id: 'account-menu'`); `Admin Console` dirender **hanya** saat `currentUser.role === 'admin'` di server.
- **`apps/web/public/js/core/app.js`, `inspector.js`, `files.js`**: Memasang `initCustomSelects({ bus })` di editor dan memanggil `syncCustomSelect()` saat nilai/state `<select>` diubah secara programatis.
- **Komponen Khusus Dipertahankan**: `contextMenu.js`, `colorPicker.js`, dan `bottomToolbar.js` tetap terpisah sesuai perannya sambil berkoordinasi lewat `overlay:close-all`.

## 4. Verifikasi & Pengujian
- **Suite Baru**: `tests/stage10-7-dropdowns.test.js` (5 test komprehensif: integrasi Account Dropdown & RBAC & CSRF POST logout & seluruh 15 `<select>` & aset statis; `computeFloatingPosition`; `initDropdowns` synthetic DOM; `initCustomSelects`/`syncCustomSelect` synthetic DOM; hygiene CSP/inline/token CSS).
- **Quality Gates**:
  - `npm test`: **`110/110` PASS** (`0` gagal, `11131.57ms`).
  - `compile_applet`: **PASS**.
  - `lint_applet`: **PASS (`138` JavaScript modules)**.
  - `npx drizzle-kit check`: **PASS (`Everything's fine`, zero schema changes)**.
  - Inline attr scan (`apps/web/views`): **`CLEAN_VIEWS`** (nol inline `style=` / `on*=`).
  - SQLite read-only: `./storage/hf-fig.db` (`integrity: ok`, `fk: []`, `2` migrations, `users: 2`, `user_sessions: 1`, `folders: 1`, `documents: 2`, `pages: 2`, `assets: 0`, `audit_logs: 26`) & `./storage/hf-fig.db.stage10.bak` (`integrity: ok`, `fk: []`).
  - Headless browser: **`NOT PERFORMED (NO_HEADLESS_BROWSER)`** — verifikasi visual & mouse/touch di browser dilakukan melalui Live Preview checklist.

## 5. Checklist Live Preview Manual
1. Login sebagai **Admin**, buka `/files/recent`, klik profil pengguna di sidebar → verifikasi header profil, **Account Settings**, **Admin Console**, separator, dan **Log Out**.
2. Uji klik kedua, klik di luar dropdown, `Escape`, `ArrowUp/Down`, `Home/End`, dan `Tab` pada Account Dropdown.
3. Login sebagai **User biasa**, verifikasi **Admin Console** tidak muncul dan `GET /admin` tetap `403`.
4. Klik **Log Out**, pastikan sesi berakhir dan kembali ke `/login`.
5. Uji custom select di `/files` (Sort, modal Create Folder & Move Project — termasuk tekan `Escape` saat dropdown di modal terbuka agar modal tidak ikut tertutup), `/files/new`, `/admin/users`, `/admin/users/create`, `/admin/users/:id`, dan Inspector editor (`Font Family`, `Font Weight`, `Case`, termasuk multi-select `Mixed` & Undo/Redo).
6. Pastikan tidak ada dropdown native browser muncul dan tidak ada menu terpotong di tepi layar atau oleh container `overflow: hidden`.
