# HF Fig Design System Specification

## Visual Reference Basis
Modeled from the supplied Figma UI3 dark-mode workspace screenshot (`public/assets/aistudio/image_2b3e1b7d.png`) and formalized across `apps/web/public/css/tokens.css`, modular CSS primitives, reusable EJS components, Vanilla JS controllers, and the HF Fig emblem (`public/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png`).

> CSS custom properties (`--hf-fig-*`) and base class prefixes (`.hf-fig-*`) were migrated completely from legacy `--figmi-*`/`.figmi-*` during Full Rebranding.

## 1. Design Tokens (`apps/web/public/css/tokens.css`)
- **Surfaces**:
  - `--hf-fig-bg-app` / `--hf-fig-bg-rail`: `#1e1e1e`
  - `--hf-fig-bg-panel` / `--hf-fig-bg-toolbar`: `#2c2c2c`
  - `--hf-fig-bg-elevated`: `#333333`
  - `--hf-fig-bg-hover`: `#383838`
  - `--hf-fig-bg-active`: `#404040`
  - `--hf-fig-bg-active-row`: `#3c3c3c`
  - `--hf-fig-bg-selected`: `rgba(13, 153, 255, 0.16)`
  - `--hf-fig-bg-input`: `#232323`
  - `--hf-fig-bg-canvas`: `#3a3a3a`
  - `--hf-fig-bg-menu`: `#252525`
  - `--hf-fig-bg-tooltip`: `#141414`
  - `--hf-fig-bg-backdrop`: `rgba(0, 0, 0, 0.55)`
- **Accents & Status**:
  - `--hf-fig-accent`: `#0d99ff`, `--hf-fig-accent-hover`: `#0b87e3`, `--hf-fig-accent-active`: `#0976c7`
  - `--hf-fig-selection-frame`: `#0d99ff`, `--hf-fig-component-purple`: `#9747ff`
  - `--hf-fig-success`: `#14ae5c`, `--hf-fig-warning`: `#ffcd29`, `--hf-fig-error` / `--hf-fig-danger`: `#f24822`
- **Text Hierarchy**:
  - `--hf-fig-text-primary`: `#ffffff`, `--hf-fig-text-default`: `#e6e6e6`, `--hf-fig-text-secondary`: `#b3b3b3`, `--hf-fig-text-muted`: `#808080`, `--hf-fig-text-disabled`: `#5c5c5c`
- **Borders, Focus, Radii & Elevation**:
  - `--hf-fig-border-subtle` (`rgba(255, 255, 255, 0.08)`), `--hf-fig-border-default` (`0.12`), `--hf-fig-border-strong` (`0.2`), `--hf-fig-border-focus` (`#0d99ff`), `--hf-fig-focus-ring`
  - `--hf-fig-radius-xs` (`3px`), `sm` (`5px`), `md` (`7px`), `lg` (`10px`), `pill` (`9999px`)
  - `--hf-fig-shadow-sm`, `--hf-fig-shadow-float`, `--hf-fig-shadow-menu`
  - Z-index scale: `--hf-fig-z-canvas` (`1`) -> `rulers` (`8`) -> `selection` (`10`) -> `panels` (`15`) -> `rail` (`20`) -> `toolbar` (`25`) -> `topbar` (`30`) -> `dropdown` (`60`) -> `context-menu` (`90`) -> `toast` (`95`) -> `tooltip` (`100`) -> `modal` (`120`).

## 2. Typography & Iconography
- **Display**: `Plus Jakarta Sans` (`--hf-fig-font-display`)
- **UI Body**: `DM Sans` (`--hf-fig-font-body`, `11px`–`12px`)
- **Numeric & Code**: `JetBrains Mono` (`--hf-fig-font-mono`, `tabular-nums`)
- **Icon Sizes**: `--hf-fig-icon-xs` (`10px`), `sm` (`12px`), `md` (`15px`), `lg` (`18px`) via SVG sprite (`svg-sprite.ejs`).

## 3. Modular CSS Cascade (`apps/web/public/css/`)
1. `tokens.css`
2. `reset.css`
3. `typography.css`
4. `layout.css` (unified `.is-workspace-collapsed`, `.is-right-narrow-hidden`, `.panel-resizer` handles with `5px` hit zone & `#0d99ff` active bar, plus responsive desktop breakpoints `<=1120px`, `<=900px`, `<=740px`)
5. `components/{scrollbars,icons,buttons,inputs,dropdowns,menus,tabs,tooltips,panels,checkboxes,color-picker}.css`
6. `editor.css` (HTML Canvas surface `.hf-canvas-surface`, `[data-active-tool='text']` text cursor, aligned `.text-editor-overlay`/`.text-editor-input`, dynamic ruler `.ruler-tick` & `.canvas-ruler-corner`, layer tree primary/multi states `.is-selected`/`.is-primary-selected`, Stage 05 selection overlay with 8 directional resize handles, external rotation handle/stem, member outlines, dashed multi-selection box, marquee rectangle, constraints widget, modal, `.workspace-toggle-btn`, `.tool-split-group`/`.tool-split-main`/`.tool-split-chevron`, and root-level `.toolbar-group-menu`)
7. `utilities.css` (`.flex-1`, `.w-compact`, `.sr-only`)

## 4. Reusable Component Library
- **EJS Primitives (`apps/web/views/components/`)**: `button.ejs`, `icon-button.ejs`, `input.ejs` *(accessible label association, `step`, `tooltip`, `disabled`, scrubbable horizontal handles)*, `dropdown.ejs` *(Stage 10.7 + 10.8 refinement: supports profile `header`, `type: 'heading'` group headers, `showCheck` active checkmark indicator, `aria-current="true"`, `href` links, CSRF `POST` form items, `danger`, `inlineChevron`, and viewport-safe fixed placement)*, `tab.ejs`, `panel-section.ejs`, `checkbox.ejs`, `color-control.ejs` *(`Mixed`/`None`/disabled/incompatible states)*, `modal.ejs`, `context-menu.ejs`, `tooltip.ejs`, `bottom-toolbar-overflow.ejs`, `bottom-toolbar-group-menu.ejs` *(root-level upward menu outside `<main>`)*, `scrub-cursor.ejs` *(virtual Pointer Lock SVG cursor)*.
- **Stage 08–09 Inspector CSS States (`inputs.css`, `color-picker.css`)**: `.is-scrubbable`, `.prop-scrub-x` (`ew-resize`), `.is-scrubbing`, `.is-mixed`, `.is-disabled`, `.is-incompatible`, `.color-swatch-box.is-none`, `.prop-lock-ratio-btn`, `.stroke-controls-stack`, `.dark-select`, `.prop-segmented`, `.text-prop-stack`, hidden number spinners, and narrow inspector `min-width: 0` overflow safety.
- **Stage 10.7 Dropdown & Custom Select Tokens (`dropdowns.css`)**: Uses exclusively `--hf-fig-*` surface, border, radius, shadow, focus ring, z-index (`--hf-fig-z-dropdown`), and typography tokens with `prefers-reduced-motion` support across `.dropdown-menu.is-fixed`, `.dropdown-menu--sort`, `.menu-group-heading`, `.menu-item-check`, `.ws-sort-dropdown`, `.ws-sort-trigger`, `.ws-account-dropdown`, `.ws-account-trigger`, `.dropdown-profile-header`, `.menu-item-form`, `.hf-select` (`.hf-select--compact`, `.hf-select--site`), `.hf-select-native`, `.hf-select-trigger`, `.hf-select-listbox`, and `.hf-select-option` (`is-selected`, `is-highlighted`, `is-disabled`, `is-mixed`, `is-incompatible`).
- **Stage 10.8 Files Workspace UI3 Dark Tokens (`site.css`, `workspace-sidebar.ejs`, `files.ejs`)**: Unified `.workspace-shell`, `.ws-sidebar`, `.ws-header`, `.ws-toolbar`, `.ws-folder-card` (including `.is-trashed`), `.ws-project-card`, and `.ws-project-list` onto `--hf-fig-*` surface/border/focus tokens; simplified Grid cards to 2 lines (Project Name + `.ws-project-activity` Relative Activity Time); List View's 4th column `Active in` (`resolveProjectActiveIn()` displaying `pages.name`); accessible sidebar root-only folder tree (`.ws-folder-tree`, `.ws-tree-item`, `.ws-tree-row`, `.ws-tree-toggle`, `.ws-tree-chevron`, `.ws-tree-link`, `.ws-tree-children`, depth indentation capped with ellipsis overflow safety); standardized folder links `/files/f/fld_<identifier>`; `.ws-search-widget`/`.ws-search-trigger`/`.ws-search-popup`/`.ws-search-results`; `.ws-empty-inline`; segmented `.ws-layout-switch`; and `.ws-context-menu` with `normal` vs `trashed` folder/project action groups.
- **Stage 10.9 Admin Console UI Alignment (`site.css`, `admin-sidebar.ejs`, `admin-*.ejs`)**: Reuses `.workspace-shell`, `.ws-sidebar`, `.ws-main`, `.ws-header`, `.ws-content`, `.ws-nav-icon`, shared Account Dropdown (`dropdown.ejs`), `.ws-empty-state`, `.admin-panel`, `.admin-stat-card`, `.admin-table-wrap` (`overflow-x: auto`), and `.admin-divider`, eliminating legacy `.admin-shell`/`.admin-header` and hardcoded gray surfaces in favor of `--hf-fig-*` tokens.
- **Stage 09 Inspector Partials (`apps/web/views/partials/inspector/`)**: Added `typography.ejs` and `text-format.ejs`, plus `autoResize` selector in `dimensions.ejs` and scrubbable `fillOpacity` input in `fill.ejs`, conditionally displayed via `[data-text-only-section]` / `[data-text-only-row]`.
- **SVG Sprite Additions**: `#ico-check` for active item checkmark inside upward toolbar group dropdowns (alongside Stage 06 `#ico-eye-off` and `#ico-unlock`).
- **Vanilla JS Modules (`apps/web/public/js/`)**: `core/{workspaceLayout,urlCleanup,dropdownBootstrap}.js`, `editor/textEditor.js`, `components/{button,dropdown,folderTree,workspaceSearch,tabs,checkbox,colorPicker,panelSection,modal,tooltip,contextMenu,toolbar,bottomToolbar,sidebar,layersPanel,inspector}.js`.
