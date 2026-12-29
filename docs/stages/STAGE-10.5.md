# STAGE 10.5 — MULTI-USER AUTHENTICATION, ADMIN MANAGEMENT, FILE MANAGEMENT & PUBLIC LANDING PAGE

- **Stage ID**: `STAGE-10.5`
- **Target Version**: `0.12.0`
- **Status**: `Ready for Review` *(NOT `Approved` — awaiting explicit user approval)*
- **Date**: `2026-12-27`
- **Active Runtime**: `Node.js v22.24.0` (`Express 4`, `EJS 7`, Pure CSS3, Vanilla JS ES Modules, `SQLite 3.54.1` via `better-sqlite3` & Drizzle ORM)

## 1. Objective
Extend HF Fig on top of the approved Stage 10 (`0.11.0`) Undo/Redo editor with multi-user, admin-managed accounts, isolated user workspaces (projects, nested folders, trash lifecycle), optimistic document autosave (`revision` conflict detection), protected assets, an admin console, and an independent HF Fig public landing page without altering the approved technology stack or starting Stage 11+.

## 2. Official URL Structure Implemented
### Public Routes
- `GET /` — Independent **HF Fig** dark-studio public landing page (non-logged-in view shows Sign in / Setup CTA; logged-in view offers Workspace quick jump + safe POST logout).
- `GET /setup`, `POST /setup` — Initial administrator bootstrap (permanently locked with `403` once at least one `admin` exists; optional `BOOTSTRAP_SECRET` timing-safe verification; automatically runs `migrateLegacyDocumentsToAdmin()`).
- `GET /login`, `POST /login` — Account sign-in with per-account + IP sliding rate limiting (`429` + `Retry-After`) and temporary-password forced rotation redirect (`/files/settings?forcePasswordChange=1`).
- `GET /logout` — Returns `405 Method Not Allowed` (`POST /logout` only, CSRF-protected).
- Zero `/register` route exists anywhere.

### Authenticated Workspace & Editor Routes
- `GET /files` — All active projects and root folders owned by the signed-in user (search, sort, order, quick project create, folder create, rename/move/duplicate/trash actions).
- `GET /files/recent` — Active projects sorted by `last_opened_at` / `updated_at`.
- `GET /files/trash` — Trashed projects with Restore, Permanent Delete, and Empty Trash controls.
- `GET /files/new`, `POST /files/new` — Safe project creation page (GET renders template/folder form without mutating DB; POST creates draft with 15s `idempotencyKey` dedupe and redirects `302` to `/files/project/:slug`).
- `GET /files/folder/:folderSlug` — Folder contents and ancestor breadcrumbs + folder POST actions (`/files/folder`, `/rename`, `/move`, `/delete` non-destructive move-up).
- `GET /files/project/:slug` — Opens Stage 00–10 Canvas Editor hydrated from SQLite `documents` + `pages` for the authenticated owner (`409` conflict prompt if project is in Trash, `404` if missing or owned by another user).
- `GET /files/settings`, `POST /files/settings/profile`, `POST /files/settings/password` — Exempt from `requirePasswordChanged` lock so users with `mustChangePassword = true` can update their password cleanly; rotating password revokes other active sessions.

### Admin Routes (`role === 'admin'`)
- `GET /admin` — System summary metrics, storage diagnostics, and recent audit activity (`audit_logs` with sensitive secrets redacted).
- `GET /admin/users` — Managed users list with search, role/status filter, and pagination.
- `GET /admin/users/create`, `POST /admin/users/create` — Provisions `user` or `admin` with generated or supplied temporary password (`must_change_password = 1`, `scrypt` hashed, shown once after creation).
- `GET /admin/users/:id`, `POST /admin/users/:id` — Edit profile, role, status (`active`/`disabled`), reset password to a temporary password, revoke active sessions, and safely delete user (`reject` when active docs exist, `reassign` documents/folders/assets to another active user, or `purge` docs/pages/assets + unlink unreferenced asset files).

### JSON APIs
- `GET /api/health` — Reports `app: "hf-fig"`, `stage: "STAGE-10.5"`, DB connection & diagnostics.
- `GET /api/documents` — Authenticated user-scoped document summary.
- `GET /api/projects`, `POST /api/projects`, `GET /api/projects/:slug`, `PUT /api/projects/:slug/document`, `PATCH /api/projects/:slug`, `POST /api/projects/:slug/duplicate`, `POST /api/projects/:slug/trash`, `POST /api/projects/:slug/restore`, `DELETE /api/projects/:slug`, `POST /api/trash/empty`.
- `GET /api/folders`, `POST /api/folders`, `PATCH /api/folders/:id`, `DELETE /api/folders/:id`.
- `GET /api/assets/:id` — Authenticated owner-only protected asset streaming (`resolveSafeStoragePath('assets', ...)` traversal guard).
- `GET /api/admin/summary` — Admin system statistics and user count diagnostics (admin user CRUD & reset/revoke actions are served via CSRF-protected SSR `/admin/*` endpoints).

## 3. Database & Persistence (`database/migrations/0001_overrated_husk.sql`)
- Backup preserved before migration: `./storage/hf-fig.db.stage10.bak` (`better-sqlite3` online backup; contained `0` documents, `0` pages, `0` assets prior to Stage 10.5).
- Active database (`./storage/hf-fig.db`): `7` application tables (`users`, `user_sessions`, `folders`, `documents`, `pages`, `assets`, `audit_logs`), `2` migrations applied, `integrity_check: ok`, `foreign_key_check: []`, zero legacy `user_id IS NULL` rows remaining.
- `migrateLegacyDocumentsToAdmin()` claims any legacy `user_id IS NULL` documents & linked `assets` atomically for the first admin, deduplicating colliding slugs (`UNIQUE(user_id, slug)`) while preserving `pages.document_id` and `assets.document_id` foreign keys.

## 4. Security & Autosave Architecture
- **Password Hashing**: Asynchronous Node built-in `crypto.scrypt` via `util.promisify` (`N=16384, r=8, p=1, keylen=64`, 16-byte random salt) verified with `crypto.timingSafeEqual` so concurrent logins never block the Express event loop. No plaintext passwords stored.
- **Sessions & Cookies**: `hf_fig_session` HTTP-only opaque token hashed (`SHA-256`) in `user_sessions` (`SameSite=Lax`, adaptive `Secure` when HTTPS).
- **CSRF & Origin Protection**: Per-session/signed-cookie CSRF token (`X-CSRF-Token` header or `_csrf` body field) + strict `Origin`/`Referer` host match on all state-mutating requests.
- **CSP**: Strict `Content-Security-Policy` (`script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'self'`), zero inline `style=` or `on*=` attributes in EJS.
- **Last-Admin Guard**: Atomic immediate SQLite transactions block demoting, disabling, or deleting the last active `admin` (`409 LAST_ADMIN_PROTECTED`).
- **Editor Autosave (`apps/web/public/js/core/autosave.js`)**: Debounced `700ms` single-flight `PUT /api/projects/:slug/document` triggered on `history:changed` (all Document Engine / Selection / Drawing / Text / Inspector / Layers / Undo-Redo commits, ignoring `'clear'`), `page:changed`, and `doc:renamed`. Chains overlapping edits made during an in-flight `PUT`, supports `Ctrl/Cmd+S` immediate flush, commits active `textEditor` edits on explicit flush/navigation/unload (`pagehide` + `keepalive`), and guards optimistic `revision` with `409 REVISION_CONFLICT`. Showcase template IDs are re-keyed per created project to guarantee unique SQLite `documents.id` / `pages.id`.

## 5. Verification Summary
- `npm test`: **95/95 PASS** (`0` failures) covering Stages 00–10.5 (isolated temp SQLite & storage per server test via `tests/helpers/testServer.js`, `tests/stage10-5-auth-admin.test.js`, `tests/stage10-5-files-autosave.test.js` including async `scrypt`, colliding legacy slug migration, and autosave race/flush coverage).
- `npm run lint` (`node scripts/check-syntax.js`): **PASS (`132` JS modules verified)**.
- `npm run db:migrate && npx drizzle-kit check`: **PASS (`SQLite 3.54.1`, `2` migrations, `7` tables)**.
- CLI bootstrap check (`scripts/bootstrap-admin.js` against isolated `/tmp` DB): **PASS**.
- Live Browser Click/Screenshot Verification: **NOT PERFORMED (`NO_HEADLESS_BROWSER`)**.

## 6. Stop Condition
Stage 10.5 is **`Ready for Review`**. Stage 11+ has **NOT** started. Awaiting explicit user approval.
