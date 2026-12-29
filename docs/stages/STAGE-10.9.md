# STAGE 10.9 — Admin Console UI Alignment

- **Stage ID**: `STAGE-10.9`
- **Actual `package.json` Version**: `0.12.0` *(target prompt proposal was `v0.13.0`; actual repository version retained without artificial bump)*
- **Status**: **`Ready for Review`**
- **Dependencies**: Stage 10.5, 10.6, 10.7, 10.8 — `Approved`
- **Scope**: UI/layout alignment of all existing Admin Console pages with the Files Workspace UI3 Dark design system. Zero new admin features, zero DB migrations, zero RBAC/security changes, Stage 10.10 not started.

## 1. Existing Admin Routes Audited
- `GET /admin` (`renderAdminDashboard`, `activeNav: 'overview'`)
- `GET /admin/users` (`renderAdminUsersList`, `activeNav: 'users'`)
- `GET /admin/users/create` (`renderAdminCreateUser`, `activeNav: 'create'`)
- `POST /admin/users/create` (`handleAdminCreateUser`)
- `GET /admin/users/:id` (`renderAdminUserDetail`, `activeNav: 'users'`)
- `POST /admin/users/:id` (`handleAdminUpdateUser`)
- `POST /admin/users/:id/reset-password` (`handleAdminResetPassword`)
- `POST /admin/users/:id/delete` (`handleAdminDeleteUser`)
- `GET /api/admin/summary` (`requireAdmin`)

## 2. Layout Before vs After
- **Before**: Legacy horizontal `.admin-shell > .admin-header` top navigation bar (`admin-header.ejs`) with inline `Sign Out` button and `Workspace Files` link, missing the Account Dropdown and using hardcoded `#16171a` / `#1f2125` / `#212327` colors.
- **After**: Unified `.workspace-shell` grid (`252px minmax(0, 1fr)`, collapsing to 1 column at `<=960px`) shared with Files Workspace:
  - Left sidebar: `apps/web/views/partials/admin-sidebar.ejs` (HF Fig brand + `Admin` badge, shared Account Dropdown `dropdown.ejs`, Administration navigation with exact active states & `aria-current="page"`, Workspace shortcut footer).
  - Main area: `.ws-main` with `.ws-header` (breadcrumbs, `.ws-page-title`, `.ws-page-subtitle`, `.ws-header-actions`) and `.ws-content`.
  - Design tokens: All admin cards, panels, tables, and dividers aligned strictly to `--hf-fig-*` UI3 Dark tokens (`var(--hf-fig-bg-panel)`, `var(--hf-fig-bg-menu)`, `var(--hf-fig-border-subtle)`).
  - Responsive safety: `.admin-table-wrap` (`overflow-x: auto`), 2-col stats grid at `<=1180px`, 1-col at `<=680px`.

## 3. Reused Components
- `apps/web/views/components/dropdown.ejs` (`id: 'account-menu'`)
- `apps/web/public/js/core/dropdownBootstrap.js` (menu dropdown + custom select enhancement)
- `apps/web/public/js/core/urlCleanup.js`
- `apps/web/public/css/tokens.css`, `apps/web/public/css/components/dropdowns.css`, `apps/web/public/css/site.css`
- Existing `.workspace-shell`, `.ws-sidebar`, `.ws-main`, `.ws-header`, `.ws-content`, `.ws-empty-state`, `.site-btn`, `.site-table`, `.site-input`, `.site-select`, `.site-alert`, `.status-tag`, `.secret-reveal-box`.

## 4. Files Changed
- **Added**: `apps/web/views/partials/admin-sidebar.ejs`, `tests/stage10-9-admin-ui-alignment.test.js`, `docs/stages/STAGE-10.9.md`
- **Modified**: `apps/web/views/pages/admin-dashboard.ejs`, `apps/web/views/pages/admin-users.ejs`, `apps/web/views/pages/admin-user-create.ejs`, `apps/web/views/pages/admin-user-detail.ejs`, `apps/web/public/css/site.css`
- **Removed**: `apps/web/views/partials/admin-header.ejs` (obsolete, zero remaining references)

## 5. Verification Results
- `npm test`: **`129/129` PASS** (`0` fail, `0` skipped, `17523.69ms`)
- `compile_applet`: **PASS** (`Build succeeded - the applet is compiled`)
- `lint_applet`: **PASS** (`Syntax verified for 142 JavaScript modules.`)
- `npx drizzle-kit check`: **PASS** (`Everything's fine`)
- SQLite read-only (`./storage/hf-fig.db`): `integrity_check: 'ok'`, `foreign_key_check: []`
- Inline style/handler scan (`apps/web/views/`): **`CLEAN_VIEWS`**
- Headless browser: **NOT PERFORMED (`NO_HEADLESS_BROWSER`)**

## 6. Stop Condition
**`STAGE 10.9 — READY FOR REVIEW`** — Stage 10.10 has NOT been started.
