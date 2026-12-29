# STAGE 16.7 — Product-Specific EJS View Separation

**Project:** HF Studio  
**Product:** HF Studio / HF Frame  
**Stage:** 16.7 — Regression & Stability  
**Task Type:** EJS Architecture Refactoring & Regression Prevention  
**Date:** 2026-12-29  
**Version:** `0.15.0` *(zero DB migrations, zero new npm dependencies)*  
**Status:** **`Implementation Complete — Manual Visual Verification Pending`**

---

## 1. Objective & Rationale

Previously, the dedicated HF Frame workspace route (`/files/frame/`) reused the general workspace hub template `apps/web/views/pages/files.ejs` with `product: 'frame'` and `isProductRoute: true`. As HF Studio expands to future products (HF Cut, HF Deck, HF Sketch, HF Doc), concentrating every product's workspace markup inside a single template increases branching complexity and regression risk.

Stage 16.7 separates HF Frame's workspace view into its own standalone EJS template while extracting genuinely reusable workspace UI regions into well-bounded shared partials.

---

## 2. Target View Architecture

```text
apps/web/views/
├── pages/
│   ├── files.ejs                  # /files, /files/recent, /files/trash, /files/folder/:uuid, Coming Soon routes
│   ├── index.ejs                  # /files/frame/:uuid (editor — unchanged)
│   └── products/
│       └── frame.ejs              # /files/frame/ (and /files/frame) dedicated HF Frame workspace
└── partials/
    ├── workspace-sidebar.ejs      # Shared sidebar (unchanged)
    ├── workspace-create-menu.ejs  # Shared + Create dropdown menu (extracted)
    ├── workspace-explorer.ejs     # Shared explorer: empty state, grid, list (extracted)
    ├── workspace-modals.ejs       # Shared workspace modals (extracted)
    └── workspace-context-menus.ejs # Shared project/folder/multi context menus (extracted)
```

- `pages/products/frame.ejs` is standalone and does **not** include `pages/files.ejs`.
- No placeholder templates were created for `cut.ejs`, `deck.ejs`, `sketch.ejs`, or `doc.ejs`.
- Future product views can follow the same explicit Express + EJS pattern under `apps/web/views/pages/products/<product>.ejs`.

---

## 3. Routing Changes (`apps/web/routes/webRoutes.js`)

| Route | Template | Notes |
| :--- | :--- | :--- |
| `GET /files` | `pages/files` | All Projects hub (unchanged, keeps Product Filter dropdown) |
| `GET /files/frame/` | `pages/products/frame` | Dedicated HF Frame workspace (`isProductRoute: true`, `product: 'frame'`) |
| `GET /files/frame` | `pages/products/frame` | Express default non-strict trailing slash matching — preserved `200 OK` parity with Stage 14.4 (no new redirect introduced) |
| `GET /files/frame/:uuid` | `pages/index` | HF Frame editor (unchanged) |
| `GET /files/design/:uuid` | `302 → /files/frame/:uuid#` | Legacy redirect (unchanged) |
| `GET /files/project/:slug` | `302 → /files/frame/:uuid#` | Legacy redirect (unchanged) |
| `GET /files/{cut,deck,sketch,doc}/` | `pages/files` | Honest Coming Soon routes (unchanged) |
| `GET /files/recent`, `/files/trash`, `/files/folder/:uuid`, `/files/trash/folder/:uuid` | `pages/files` | Secondary workspace views (unchanged) |

`renderWorkspaceError()` was updated with optional `forcedProduct` and `forcedIsProductRoute` parameters and now propagates `isProductRoute` and `activeProductMeta` so error fallbacks for `/files/frame/` also render `pages/products/frame` (instead of silently falling back to `pages/files`).

All authentication, password-change enforcement, ownership isolation, CSRF protection, query sanitization, parameter validation, and security headers remain unchanged.

---

## 4. Extracted Shared Partials

1. `apps/web/views/partials/workspace-create-menu.ejs` — Header `+ Create` dropdown (`HF Frame` form, disabled `Coming Soon` products, `Folder` modal trigger).
2. `apps/web/views/partials/workspace-explorer.ejs` — Empty state, List View table (`Name`, `Last Modified`, `Created`, `Type`), Folder Grid, and Project Grid.
3. `apps/web/views/partials/workspace-modals.ejs` — Create Project, Create Folder, Rename Folder, Move Folder, Rename Project, Move Project, and Confirm Danger modals.
4. `apps/web/views/partials/workspace-context-menus.ejs` — Project, Folder, and Multi-Select context menus.

Each partial accepts explicit locals with zero `isProductRoute` branching inside.

---

## 5. Verification Results

- **Stage 16.7 Targeted Tests (`tests/stage16-7-product-view-separation.test.js`):** **`2/2` PASS** (`1,771 ms`) — verifies view hierarchy, zero placeholder product templates, standalone `frame.ejs`, resolved EJS includes, zero inline `style=`/`on*=`, exact Express `res.render` view names (`pages/files`, `pages/products/frame`, `pages/index`), required locals, HF Frame logo & product identity, search/sort/Grid/List, folder/create/modal/context-menu markup, auth redirects, ownership isolation, legacy redirects, error fallback rendering `pages/products/frame`, CSP headers, and unchanged SQLite schema.
- **Full Regression Suite (`npm test`):** **`298/298` PASS** (`0` fail, `0` skipped, `33,256.17 ms`).
- **Build & Syntax Lint (`compile_applet`, `lint_applet`):** Build succeeded; syntax verified for **`223`** JavaScript modules.
- **Database Integrity (`npm run db:check`, `npx drizzle-kit check`):** `healthy: true` (`SQLite 3.54.1`, `wal`, `foreignKeysEnabled: true`, `integrityOk: true`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, `invalidCount: 0`); `Everything's fine`.
- **CSP Static Audit:** **`60`** EJS templates scanned under `apps/web/views`, **`0`** inline `style=` or `on*=` issues (`CSP_CLEAN`).
- **Live HTTP Route Verification (`http://localhost:3000`):** `/`, `/files`, `/files/frame/`, `/files/frame`, `/files/frame/:uuid`, and `/files/cut/` all returned expected statuses (`200` / `302 /login?next=...#`), `Cache-Control: no-store`, and strict `Content-Security-Policy` headers.
- **Manual Browser Visual Verification:** **`Pending`** — requires project owner visual confirmation before changing status to `Approved`.

---

## 6. Regressions Checked

- Unified `/files` hub (`Product Filter` dropdown, mixed products, `All Projects` identity).
- `/files/frame/` and `/files/frame` coexistence (both return `200 OK` matching Stage 14.4 tests; non-Frame records excluded; hub Product Filter dropdown omitted).
- `/files/frame/:uuid` editor route, `?from=` back-link preservation, and legacy `302` redirects.
- Folder navigation, Create menu, modals, context menus, sorting, search, and Grid/List layout switching.
- Authentication redirects, cross-user ownership isolation, CSRF hidden fields, and zero CSP violations.
- Database schema, `metadata_json.product`, and migration state remain completely unchanged.

---

## 7. Approval Checklist (Owner Manual Verification)

- [ ] Visit `/files` and verify All Projects hub, Product Filter dropdown, Create menu, Grid/List, sorting, and context menus.
- [ ] Visit `/files/frame/` and verify HF Frame breadcrumb, HF Frame logo mark, no Product Filter dropdown, Create menu, search, sort, Grid/List, folder navigation, and context menus.
- [ ] Open a project at `/files/frame/:uuid` and verify back navigation returns to `/files/frame/` cleanly.
- [ ] Confirm zero browser console errors, broken assets, or CSP violations.
