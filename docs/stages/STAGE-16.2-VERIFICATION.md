# Stage 16.2 — Manual Visual Verification Checklist

> **Stage:** Stage 16.2 — Performance Optimization Implementation  
> **Parent Stage:** [`Stage 16 — Performance & Optimization`](STAGE-16.md)  
> **Implementation Report:** [`STAGE-16.2.md`](STAGE-16.2.md)  
> **Baseline Audit:** [`STAGE-16.1.md`](STAGE-16.1.md) *(preserved unchanged)*  
> **Current Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Verification Type:** **Owner-Performed Manual Browser Review** *(distinct from automated tests)*  
> **Date Prepared:** `2026-12-29`

---

## Automated Verification Already Executed *(Not a Substitute for Owner Review)*

- `npm test` (`node --test tests/*.test.js`): **`257/257` PASS** (`0` fail, `0` cancelled, `0` skipped, `37,618.25 ms`), including `tests/stage16-2-performance.test.js` (`5/5` PASS).
- `npm run lint` / `lint_applet` (`node scripts/check-syntax.js`): **PASS (`206` JavaScript modules verified)**.
- `compile_applet`: **PASS**.
- `npm run db:check` & `npx drizzle-kit check`: **PASS** (`storage/hf-studio.db` `healthy: true`, `SQLite 3.54.1`, `WAL`, `4` migrations, `7` tables, `0` FK violations, `0` invalid JSON).
- Isolated CPU / Overlay / HTTP benchmarks: recorded in [`STAGE-16.2.md`](STAGE-16.2.md).
- **Unavailable Automated Telemetry:** Live Chromium paint/FPS/LCP/TTI profiling is **`Unavailable`** in this container (no Chromium/Playwright binary installed).

---

## Test Environment Preparation (Manual Browser Review)

- Open the running HF Studio / HF Frame application in a modern desktop browser (Chrome/Edge/Firefox) with **DevTools** open (`Console` and `Network` tabs).
- Use a real test document across three sizes where possible:
  - **Small:** ~2 frames / ~20 nodes
  - **Medium:** ~25 frames / ~275 nodes
  - **Large:** ~100 frames / >80 top-level or nested layers (e.g., 100–1,590 nodes)
- Do **not** rely on the AI Studio iframe preview toolbar Reload button to test route refresh; use a direct browser tab (`F5` / `Ctrl+R`) when verifying URL/refresh behavior.
- Fill in **Pass/Fail** and **Notes** for every test below before changing Stage 16.2 from `Implementation Complete — Manual Visual Verification Pending` to `Approved`.

---

## A. Canvas Rendering

| Test ID | Preconditions | Exact Steps | Expected Result | Pass/Fail | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`MV-162-A01`** | Small, Medium, and Large documents exist in HF Frame | 1. Open Small document in `/files/frame/:uuid`.<br>2. Open Medium document.<br>3. Open Large document (`>80` layers, e.g., 100 frames). | All three tiers render accurately with crisp shapes, frame labels, fills, strokes, and text. No blank canvas, stuck loader, or visual flicker. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-A02`** | Large document with frames distributed across canvas bounds | 1. Pan far right/down so most frames are off-screen.<br>2. Pan back so frames re-enter from all four viewport edges slowly.<br>3. Zoom out to view all frames at once. | Off-screen objects are skipped smoothly; entering frames appear cleanly with zero pop-in lag, missing fills, or missing sibling layers. Layer order (`DEC-010`) remains identical. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-A03`** | Any document open in editor | 1. Pan continuously with Space+drag / middle mouse / trackpad wheel.<br>2. Zoom in (`200%`, `400%`) and out (`25%`, `10%`) anchored at cursor.<br>3. Use Zoom to Fit (`Shift+1`). | Pan and zoom feel smooth and cursor-anchored. Rulers track camera offset accurately without stale ticks or missing labels. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-A04`** | Grid visible in canvas | 1. Inspect dot grid at `50%`, `100%`, `200%`, and `400%`.<br>2. Pan slowly across the origin crosshair `(0, 0)`. | Adaptive dot grid aligns cleanly with document `(0, 0)` origin, major/minor dots look crisp with no tile seams, stretching, or disappearing pattern. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-A05`** | Editor open on standard/HiDPI display or with DevTools device emulation | 1. Resize browser window horizontally and vertically (including collapsing left/right sidebars).<br>2. Test at `1×` and `2×` DPR (if available). | Canvas backing store resizes sharply without stretching, blurring, or losing camera position. No unwanted flash or blank frame during sidebar resize. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-A06`** | Frame containing rotated shapes, thick strokes, corner radii, clipped children (`clipContent`), and gradients/shadows | 1. Position each object right at the viewport edge (partially off-screen).<br>2. Pan slowly across the edge.<br>3. Toggle `Clip content` on the parent Frame. | Rotated corners, strokes, shadows, and clipped child boundaries never clip prematurely at the viewport edge or leak outside the parent Frame. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-A07`** | Document containing multiple Text nodes with different families, weights, line heights, wrapping, and non-zero letter spacing | 1. Hard-reload editor (`Ctrl+Shift+R`).<br>2. Inspect Text nodes before and after web fonts finish loading.<br>3. Double-click a Text node to edit, type characters, and commit. | Text wraps, aligns, and spaces accurately with no stale width clipping after font loading completes. Inline DOM editor aligns precisely with rendered Canvas text. | `[ ] PASS` / `[ ] FAIL` | |

---

## B. Selection and Editing

| Test ID | Preconditions | Exact Steps | Expected Result | Pass/Fail | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`MV-162-B01`** | Document with overlapping layers, groups, frames, and component instances | 1. Click single layers on canvas.<br>2. `Shift+Click` multiple layers.<br>3. Verify frontmost sibling (`DEC-010` index `0`) wins overlapping clicks. | Single and multi-selection highlight accurately on canvas, Layers panel, and Right Inspector (`Mixed` shown where values differ). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-B02`** | Large document with frames inside and outside viewport | 1. Drag a marquee box across multiple objects (including partially clipped children inside a Frame).<br>2. Release pointer. | Marquee box tracks pointer cleanly; only intersected/visible eligible nodes are selected without selecting hidden/locked or clipped-out children. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-B03`** | Selected shape/frame/group | 1. Drag-move rapidly across canvas and release.<br>2. Resize from corner and edge handles (and with `Shift`).<br>3. Rotate using external rotate handle (and with `Shift` 15° snap). | Final dropped position/size/angle matches the final pointer coordinate accurately (no lost last event from `rAF` coalescing). Inspector X/Y/W/H/R stay synced. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-B04`** | Selected single/multi objects | 1. Pan and zoom while selection outline and handles are visible.<br>2. Hover all 8 resize handles + rotate handle. | Outline, member boxes, size badge, and rotation-aware custom cursors stay aligned with canvas objects with zero stale ghost boxes or lagging handles. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-B05`** | Vector node created with Pen Tool (`P`) | 1. Double-click vector to enter Vector Edit Mode.<br>2. Drag vertices and Bézier handles.<br>3. Pan and zoom while editing.<br>4. Press `Escape` or `Enter` to exit. | SVG vector overlay segments, vertices, and Bézier handles track pan/zoom cleanly without disappearing, duplicating, or drifting. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-B06`** | After moves, resizes, rotations, text edits, component edits, and vector edits | 1. Press `Ctrl/Cmd+Z` repeatedly.<br>2. Press `Ctrl/Cmd+Shift+Z` (or `Ctrl+Y`). | Every edit undoes and redoes cleanly with Canvas, Layers, Selection, and component instances reflecting the exact restored state (no stale cache). | `[ ] PASS` / `[ ] FAIL` | |

---

## C. Prototype System *(Stage 15.8 & Stage 15.9 Preservation)*

| Test ID | Preconditions | Exact Steps | Expected Result | Pass/Fail | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`MV-162-C01`** | Document with multiple Frames (including `>24` Frames if testing Large tier) | 1. Switch from `Design` to `Prototype` mode.<br>2. Verify SVG Connection Map is visible.<br>3. Switch back to `Design` mode. | Connection noodles, flow badges, and handles appear in `Prototype` mode (`hidden` attribute removed, `viewBox` synced) and vanish in `Design` mode (`hidden` restored). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C02`** | `Prototype` mode active | 1. Select or hover a Frame.<br>2. Drag from its east `+` connection handle to another Frame.<br>3. Drag another noodle to empty canvas and press `Escape` or release. | Draft Bézier curve follows pointer smoothly with final-coordinate accuracy on drop. Valid drop creates interaction; `Escape`/empty drop cancels cleanly with no leftover line. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C03`** | `Prototype` mode active, Frame selected | 1. Inspect east `+` connection handle position at `50%`, `100%`, and `200%` zoom. | Handle remains clearly offset `+16px` east of the frame border, clearing the east resize handle without overlap or clipping (**Stage 15.8** invariant). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C04`** | `Prototype` mode active on page with multiple frames/noodles (incl. `>24` frames) | 1. Move pointer across frames and noodles.<br>2. Click a noodle to select it.<br>3. Press `Delete` with noodle selected vs frame selected. | Hover reveals handle and highlights noodle cleanly (even with `>24` frames). Selected noodle shows retarget affordance and `Delete` removes only the noodle (not the Frame). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C05`** | Frame with `On Click`, `On Drag`, `While Hovering`, and `While Pressing` triggers wired | 1. Click **Present / Preview**.<br>2. Hover over trigger element and move away.<br>3. Press and hold, then release.<br>4. Drag trigger element.<br>5. Click trigger element. | All 4 triggers fire reliably with no missed hover enter/leave transitions, no lag on Large documents, and proper drag suppression. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C06`** | Prototype with `Navigate to`, `Open overlay`, `Close overlay`, `Back`, `Scroll to`, and `Open link` | 1. Step through each action using `Instant`, `Dissolve`, `Move in/out`, `Push`, `Slide in/out`.<br>2. Trigger `Back` and `Close overlay`. | Transitions render crisply without canvas flash, stuck animation state, or broken back-stack navigation. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C07`** | Frame with overflowing child layers inside Preview and Player | 1. In Prototype Inspector → **Preferences → Scroll overflow**, test `No scrolling`, `Vertical`, `Horizontal`, and `Both directions`.<br>2. Scroll rapidly with trackpad/wheel inside Preview and navigate to another frame and back. | Scrolling stays clamped to frame bounds for the selected mode only, moves smoothly without backing-store flicker, hit-tests scrolled buttons accurately, and resets cleanly on navigation (**Stage 15.9**). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C08`** | Document with multiple Frames in `Prototype` mode | 1. Deselect everything — verify empty-selection `Flows` list appears and `Interaction` + `Preferences` are hidden.<br>2. Click a flow item in `Flows`.<br>3. Assign a flow to a Frame that already has a flow or move an existing flow starting point to another Frame that already has one.<br>4. Undo/Redo. | Clicking flow selects & navigates to Frame. Strict **1 flow per Frame** rule replaces old flow cleanly, helper text stays collapsed when empty, and Undo/Redo restores overwritten flow atomically (**Stage 15.9**). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-C09`** | Link-shared document (`visibility: 'link'`) | 1. Open `/share/proto/:uuid` in a separate tab (including incognito/guest).<br>2. Test clicks, hovers, presses, drags, rapid wheel scrolling, flow switcher, and restart (`R`). | Standalone Player renders without `editor.css`/`site.css`, executes all triggers & scroll modes smoothly, and stays cleanly isolated from editor chrome. | `[ ] PASS` / `[ ] FAIL` | |

---

## D. Layers and Inspector

| Test ID | Preconditions | Exact Steps | Expected Result | Pass/Fail | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`MV-162-D01`** | Small document (`<=80` layers) and Large document (`>80` layers, e.g., `120–1,590`) | 1. View page source (`Ctrl+U`) or inspect Network HTML response for `/files/frame/:uuid`.<br>2. Observe Layers panel immediately on page load. | Small doc renders all layer rows in SSR; Large doc caps initial SSR rows at **`80`** (`data-layers-truncated="true"`). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-D02`** | Large document (`>80` layers) | 1. Load `/files/frame/:uuid`.<br>2. Inspect `#layers-tree` (or equivalent list container) in DevTools Elements once initialized.<br>3. Scroll to the bottom of the Layers panel. | Panel hydrates immediately to the **full** layer tree with `data-layers-truncated` and `data-layers-total` removed — no permanently missing or empty layers after load. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-D03`** | Document with nested Frames, Groups, Components, and Instances | 1. Expand and collapse parent rows.<br>2. Confirm indentation, chevron toggles, and `❖`/`◇` icons. | Hierarchy matches document structure accurately with expand/collapse state preserved across selection updates. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-D04`** | Any document open | 1. Select layer in tree.<br>2. Toggle visibility (eye) and lock icons (including parent inheritance).<br>3. Double-click or press `F2` to rename.<br>4. Drag-and-drop to reorder/reparent. | All mutations sync immediately to Canvas and Inspector, persist across page reload, and undo cleanly via `Ctrl/Cmd+Z`. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-D05`** | Multi-page document | 1. Open left sidebar Search (`Pages` & `Layers` hidden).<br>2. Filter by category (`Text`, `Component`, `Instance`, `Shape`, etc.) and toggle `Match case` / `Whole words`.<br>3. Click a result inside a collapsed Frame on another page. | Search switches pages, expands collapsed ancestors (`revealLayer`), selects node, centers Canvas, and never marks document dirty. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-D06`** | Single and multi-selection | 1. Switch rapidly between Empty selection, Frame, Text, Vector, Component, Instance, and multi-selection.<br>2. Edit X/Y/W/H, fill, stroke, opacity, typography, and component overrides (including Undo/Redo). | Right Inspector displays the correct contextual sections (`Page Background` only when empty), updates Canvas immediately, and keeps custom dropdowns synced without stale labels. | `[ ] PASS` / `[ ] FAIL` | |

---

## E. Workspace and Sharing

| Test ID | Preconditions | Exact Steps | Expected Result | Pass/Fail | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`MV-162-E01`** | Signed out | 1. Open `/` in incognito tab.<br>2. Check header, hero preview, 4-tab showcase, Capabilities, Workflow, footer, and mobile viewport. | Dark-neutral HF Studio landing page renders with `landing.css` only (no `editor.css`), zero broken images/icons, and clean responsive spacing. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-E02`** | Authenticated user | 1. Visit `/login` (signed out) and sign in.<br>2. Visit `/files`, `/files/frame/`, `/files/recent`, `/files/trash`, `/files/settings`, and `/admin` (if admin).<br>3. Test `+ Create`, `Product Filter`, `Alphabetical` sort, Grid/List toggle, Live Search, and context menus. | Every workspace, auth, and admin route renders cleanly with `site.css` (and **no** `editor.css` leakage) — zero unstyled controls or broken buttons/modals. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-E03`** | Authenticated owner | 1. Open `/files/frame/:uuid`.<br>2. Check Topbar, Left Rail, Sidebar, Canvas, Bottom Toolbar, Right Inspector, Export panel, and Share dialog. | Full HF Frame editor layout, dark UI3 tokens, `.hf-btn` controls, dropdowns, modals, and tool icons look identical to pre-16.2 behavior. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-E04`** | Project set to `visibility: 'link'` (`view` and `edit`) | 1. Open `/share/view/frame/:uuid` as guest (signed out).<br>2. Open `/share/frame/:uuid` and `/share/edit/frame/:uuid` as guest and as another signed-in user.<br>3. Confirm edit access obeys `accessLevel`. | Shared editor views load cleanly (`editor.css`, `share-player.css`, `site.css`), show read-only banner or `Sign in to edit` CTA for guests, and never leak owner-private settings. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-E05`** | Project set to `visibility: 'link'` | 1. Open `/share/proto/:uuid`.<br>2. Resize browser from desktop to narrow width.<br>3. Open flow selector dropdown and hover tooltips. | Standalone Player loads `share-player.css` without `editor.css` or `site.css`; header, dropdowns, tooltips, flow menu, and canvas frame scale cleanly. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-E06`** | All routes above | 1. Visually scan buttons, inputs, scrollbars, menus, tabs, tooltips, checkboxes, badges, and share/player chrome across `/`, `/login`, `/files`, `/files/frame/:uuid`, `/share/view/frame/:uuid`, and `/share/proto/:uuid`. | Zero missing styles, zero invisible text, zero misaligned icons, and zero accidental overflow/scrollbars caused by CSS scoping (`share-player.css` extraction). | `[ ] PASS` / `[ ] FAIL` | |

---

## F. Network and Browser Diagnostics

| Test ID | Preconditions | Exact Steps | Expected Result | Pass/Fail | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`MV-162-F01`** | DevTools Console open | 1. Navigate across `/`, `/login`, `/files`, `/files/frame/:uuid`, Preview, `/share/view/frame/:uuid`, and `/share/proto/:uuid`.<br>2. Perform drag, zoom, search, autosave, and Undo/Redo. | **Zero** uncaught JS errors, **zero** CSP violations (`Refused to execute inline script` / `style`), and **zero** hydration/DOM warnings. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-F02`** | DevTools Network open (Preserve log off per route) | 1. Load each route listed in `MV-162-F01`.<br>2. Filter by status `>=400`. | **Zero** unexpected `404` or `500` requests for JS modules, CSS files, fonts, icons, or images. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-F03`** | DevTools Network filtered to `CSS` | 1. Inspect CSS requests on `/`, `/login`, `/files`, `/share/proto/:uuid`, and `/files/frame/:uuid`. | `/` loads only 4 CSS (`landing.css`); `/login` & `/files` do **not** load `editor.css` or `share-player.css`; `/share/proto/:uuid` loads `share-player.css` and **not** `editor.css`/`site.css`; editor loads `editor.css` (`~75.7 KB` raw). | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-F04`** | DevTools Network response headers | 1. Check `Content-Encoding` and `Vary` on `/static/css/editor.css`, `/static/js/core/app.js`, and large `/files/frame/:uuid` HTML. | Responses `>= 1024 B` return `Content-Encoding: br` (or `gzip`) and `Vary: Accept-Encoding` when client advertises support. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-F05`** | DevTools Network response headers & hard/normal reload | 1. Inspect `Cache-Control` and `ETag` on `/static/css/editor.css` vs `/static/css/editor.css?v=16.2` vs `/api/projects` & `/files/frame/:uuid`.<br>2. Reload `/static/css/editor.css` normally. | Unversioned static asset: `public, max-age=300, must-revalidate` with `ETag` (`304 Not Modified` on revalidation); `?v=...` URL: `public, max-age=31536000, immutable`; all `/api/*`, auth, editor, shared, and player HTML responses: **`Cache-Control: no-store`**. | `[ ] PASS` / `[ ] FAIL` | |
| **`MV-162-F06`** | Visual inspection + optional DevTools Performance recording | 1. Load Large editor and switch tabs/sidebars.<br>2. Pan/zoom rapidly and scroll Preview/Player.<br>3. Check for visible layout shifts (CLS) or flashing white/blank canvas frames. | No abrupt layout jumps on initial hydration (Layers panel populates cleanly in-place), no canvas flicker during scroll/resize, and noticeably smoother pan/hover responsiveness on Large documents. | `[ ] PASS` / `[ ] FAIL` | |

---

## Sign-Off (Project Owner)

- **Reviewer:** `___________________________`
- **Review Date:** `___________________________`
- **Browser & OS:** `___________________________`
- **Overall Result:** `[ ] Approved` / `[ ] Changes Requested`
- **Follow-Up Notes:** `___________________________`

> **Stage Status Rule:** Stage 16.2 remains **`Implementation Complete — Manual Visual Verification Pending`** until the owner completes this checklist and explicitly approves it.
