# BOARD — Design System

**Aesthetic direction:** Quiet Swiss Gallery (inspired by Cosmos.so, set in Helvetica / neo-grotesque)  
**Scope:** Every surface in Board — Home, Canvas Chrome, Tool Dock, Selection Bar, Menus, Drawers, Media Controls, Link Cards, Minimap, Frames, Focus View, Dialogs, and Dark Board mode.

---

## 1. Core Design Principles

1. **The work carries the color.** All application chrome is strictly achromatic (alabaster, pure white, stone neutrals, deep ink, obsidian dark). Interface elements must never compete visually with photography, color studies, motion clips, or typography on the canvas.
2. **One mathematical baseline.** Every floating capsule in the top bar and bottom bar shares the exact same **`40px` (`2.5rem`)** outer height with **`32px` (`2rem`)** inner hit targets. Never mix arbitrary pill heights in the same visual row.
3. **Weightless, full-bleed canvas.** The canvas fills 100% of the viewport edge-to-edge. Chrome floats above it as frosted translucent capsules with `1px` hairlines and whisper-soft ambient shadows—never heavy solid header slabs or thick colored accent bars.
4. **Progressive disclosure.** Media controls appear on hover after first play. Video review pins the selected clip's controls and reveals In and Out buttons. Tool labels live in dock tooltips. Selection actions appear when shapes are selected.
5. **One functional spatial accent.** Vibrant magenta (`#e92784` / `#bd125f`) is reserved *exclusively* for spatial precision overlays: alignment guides, Smart Selection gutter spacing handles (`|` / `—`), and drag-to-swap center dots (`◉`). Never use magenta for decorative chrome.
6. **Swiss typographic discipline.** Clean Helvetica / neo-grotesque sans throughout, tight negative tracking on titles, strict `tabular-nums` on every percentage, frame counter, timecode, and pixel readout.

---

## 2. Color Tokens

All tokens live on `:root` / `.board-view` in `src/uiThemes.css` (loaded last as the authoritative design-system stylesheet).

### Light Mode (Default Gallery)

| Token | Value | Usage |
| --- | --- | --- |
| `--ds-canvas` | `#f6f6f4` | Default board canvas & Home gallery floor |
| `--ds-canvas-grid` | `#d2d2cc` | Subtle tldraw dot grid |
| `--ds-surface` | `#ffffff` | Solid cards, dialogs, dropdown menus, link cards |
| `--ds-surface-subtle` | `#fafaf8` | Home sidebar, subtle card insets, form wells |
| `--ds-surface-muted` | `#efefec` | Hover fills, secondary pills, inactive tag chips |
| `--ds-glass` | `#ffffff` | Floating canvas capsules (opaque to preserve Windows ClearType subpixel rendering) |
| `--ds-glass-strong` | `#ffffff` | Side drawers, menus & minimap (opaque for crisp text) |
| `--ds-border` | `rgb(18 18 18 / 9%)` | Primary `1px` hairline border on glass & cards |
| `--ds-border-strong` | `rgb(18 18 18 / 18%)` | Hover/focus border & crisp dividers |
| `--ds-ink` | `#111111` | Primary text, icons, solid active pill backgrounds |
| `--ds-ink-secondary` | `#4a4a46` | Secondary labels, inactive icon stroke |
| `--ds-ink-muted` | `#7a7a74` | Captions, timestamps, version subtitle, shortcuts |
| `--ds-ink-on-solid` | `#ffffff` | Text/icons on `--ds-ink` solid buttons |

### Dark Mode (Dark Board, Media HUDs & Focus View)

| Token | Value | Usage |
| --- | --- | --- |
| `--ds-dark-canvas` | `#0f0f10` | Dark board canvas & Focus View backdrop |
| Grid dots | `rgb(0 0 0 / 16%)` · dark `rgb(255 255 255 / 12%)` | 1.5 px canvas dots (`BoardCanvasGrid.tsx`); lines use `5%`. Spacing never drops below 18 px on screen |
| `--ds-dark-canvas-grid` | `#2b2b2f` | Subtle dark dot grid |
| `--ds-dark-surface` | `#18181b` | Solid dark cards, dialogs, menus |
| `--ds-dark-glass` | `rgb(22 22 25 / 86%)` | Dark floating capsules (`blur(20px)`) |
| `--ds-dark-hud` | `rgb(15 15 17 / 92%)` | Media scrub bars, Progress pills |
| `--ds-dark-border` | `rgb(255 255 255 / 11%)` | Crisp luminous hairline in dark mode |
| `--ds-dark-muted` | `rgb(255 255 255 / 9%)` | Dark hover fills & secondary pills |
| `--ds-dark-ink` | `#f4f4f5` | Primary dark-mode text & icons |
| `--ds-dark-ink-muted` | `rgb(255 255 255 / 54%)` | Secondary dark-mode metadata & timecodes |

### Functional & Semantic Accents (Use Sparingly)

| Token | Value | Usage |
| --- | --- | --- |
| `--ds-spatial` | `#e92784` | Smart Selection gutter handles, reorder dots, snap guides |
| `--ds-spatial-badge` | `#bd125f` | Pixel distance pills during snapping/gutter drag |
| `--ds-success` | `#15803d` / `#22c55e` | Synced status dot & subtle confirmation |
| `--ds-warning` | `#a16207` / `#fefce8` | Sync notice / conflict banners |
| `--ds-danger` | `#dc2626` | Destructive Delete / Remove icons & error alerts |

---

## 3. Typography

- **Primary UI & Display Font:** **`DM Sans Variable`** (`@fontsource-variable/dm-sans/standard.css`, by Colophon Foundry, OFL open-source, bundled locally with BOTH `wght` and `opsz` optical-size axes — chosen as the closest zero-cost, offline-safe geometric neo-grotesque match to ABC Dinamo's **ABC Oracle**; falls back to `"Helvetica Neue", Helvetica, Arial, sans-serif`).
- **Windows ClearType & Optical Sizing Rules:**
  - Always set `font-optical-sizing: auto` so `13px` UI controls use the sturdy small-size optical cut (`opsz: 13`) while large headings use the refined display cut.
  - **Never** put `backdrop-filter: blur(...)` on text-bearing UI capsules/menus/panels (it disables Windows ClearType subpixel antialiasing and makes small text look spindly/fuzzy). Keep text-bearing chrome opaque (`#ffffff` light / `#18181b` dark).
  - **Never** force `-webkit-font-smoothing: antialiased` or negative letter-spacing on small UI text (`< 18px`); keep `letter-spacing: 0` below `18px` and reserve negative tracking (`-0.025em` to `-0.035em`) strictly for headings.
- **Strict Two-Weight System:** Use **`400` (Regular)** for body copy, buttons, menu items, page labels, and metadata, and **`700` (Bold)** for headings, board titles, active tabs, counts, and primary actions.
- **Tabular / Technical Numbers:** `font-variant-numeric: tabular-nums` on all zoom readouts, frame counters (`18/37`), video timecodes (`0:04/0:12`), pixel badges (`24`), and counts.
- **No decorative serifs.** All headings, titles, labels, and menus use the unified two-weight geometric neo-grotesque stack.
- **Canvas text uses the interface typeface.** tldraw's `sans` font is mapped to `DM Sans Variable` in `boardThemes` and is the default for new text, notes and labels. tldraw's handwriting (`draw`) font is no longer the default; existing shapes keep the font they were made with.

| Role | Size | Weight | Line Height | Tracking |
| --- | --- | --- | --- | --- |
| Home Display (`h1`) | `clamp(2.1rem, 4vw, 3.1rem)` | `700` (Bold) | `1.02` | `-0.035em` |
| Dialog Title (`h2`) | `1.15rem` (18.4px) | `700` (Bold) | `1.2` | `-0.025em` |
| Board Title (Header) | `13.5px` | `700` (Bold) | `1.1` | `-0.01em` |
| UI Control / Menu Item | `13px` | `400` (Regular) | `1` | `0` |
| Active Tab / Count / Primary CTA | `13px` | `700` (Bold) | `1` | `0` |
| Badge / Meta / Subtitle | `10.5px–11px` | `400` (Regular) | `1.1` | `0` |

---

## 4. Sizing, Spacing & Radius Scale

### Sacred Chrome Heights
- **Floating Capsule Height (`--ds-pill-h`):** `40px` (`2.5rem`) — mandatory for `.whiteboard-title`, `.board-page-trigger`, `.whiteboard-sync`, `.whiteboard-canvas-actions`, `.board-selection-controls`, and `.board-view-controls`.
- **Inner Hit Target (`--ds-btn-h`):** `32px` (`2rem`) — circular `32px × 32px` for icon buttons, `32px` tall pill for text buttons inside `40px` capsules (`4px` uniform outer inset!).
- **Bottom tool dock:** Drawing, organization and import tools share one horizontal capsule. On narrow screens the dock scrolls horizontally.
- **Canvas Edge Margin (`--ds-edge`):** `14px` (`0.875rem`) consistently on top, left, right, and bottom.

### Border Radii
- `--ds-radius-pill: 999px` — Top header capsules, bottom tool dock, selection bar, camera/history bar, buttons inside capsules, tags, media scrub bar.
- **Layer selection:** Use a solid ink fill with inverse text and icons. Consecutive selected rows form one block with rounded outer corners.
- `--ds-radius-panel: 16px` (`1rem`) — Side panel (Layers/Search/Similar), Dialogs, Board cards on Home, Minimap.
- `--ds-radius-card: 12px` (`0.75rem`) — Rich Link / YouTube cards, Dropdown menus, Progress banners, Unfinished Import bar.
- `--ds-radius-control: 8px` (`0.5rem`) — Menu items, form inputs, layer rows, list entries, grid inputs.

### Elevation & Blur
- **Glass Capsule (`--ds-shadow-glass`):** `0 1px 2px rgb(0 0 0 / 4%), 0 8px 24px rgb(0 0 0 / 5%)` + `backdrop-filter: blur(20px) saturate(1.2)`.
- **Popover / Dropdown (`--ds-shadow-popover`):** `0 2px 6px rgb(0 0 0 / 6%), 0 16px 40px rgb(0 0 0 / 10%)`.
- **Modal Dialog (`--ds-shadow-modal`):** `0 24px 64px rgb(0 0 0 / 18%), 0 2px 8px rgb(0 0 0 / 6%)`.

---

## 5. Layout Architecture

1. **Full-Bleed Canvas:** `.board-view` renders `100%` height; `<header class="board-header">` floats at `inset: 0 0 auto 0` with `pointer-events: none` (only its inner capsules accept pointer events).
2. **Top Chrome Row (all `40px` height):**
   - **Left cluster:** Back + Board Title/Version capsule (`whiteboard-title`) + Page switcher capsule (`board-page-trigger`), `8px` gap.
   - **Right cluster:** Sync status pill (`whiteboard-sync`) + Unified action capsule (`whiteboard-canvas-actions`: Search, Layers, Dark toggle, Import Miro, Version History, Backup), `8px` gap.
3. **Left Edge Rail:** Vertically centered (`top: 50%; left: 14px; transform: translateY(-50%)`), single-column monochrome icon capsule (`44px` wide) with instant right-side hover tooltips (`data-tip`) showing tool name + keyboard shortcut.
4. **Floating Contextual Selection Bar:** `40px` capsule that floats `12px` above the selection, centred on it, like tldraw's contextual toolbars. It flips below the selection when the top chrome is in the way, stays clamped between the header and the bottom controls, follows the camera, and hides while shapes are dragged, resized or edited. It is the only selection toolbar; tldraw's image and video toolbars are disabled. For a lone frame it clears the frame's title as well; for a lone group or frame it names the container and its item count (`Group · 4 items`, `Frame · empty`).
5. **Right Inspector Drawer (Layers / Search & Tags / Similar):** `top: 66px; right: 14px; bottom: 66px; width: 312px`.
6. **Bottom-Right Controls:** Camera + History unified `40px` capsule (`bottom: 14px; right: 14px`). Minimap docks right above it (`bottom: 66px; right: 14px`).

---

## 6. Component Specifications

- **Active States:** Solid `--ds-ink` (`#111111` light / `#ffffff` dark) fill with `--ds-ink-on-solid` text/icon. Never use colored drop-shadows or bottom accent bars.
- **Hover States:** Soft `--ds-surface-muted` (`#efefec` light / `rgb(255 255 255 / 9%)` dark), `140ms ease`.
- **Focus Ring:** `0 0 0 2px rgb(17 17 17 / 22%)` (light) or `0 0 0 2px rgb(255 255 255 / 28%)` (dark).
- **GIF & MP4 Controls:**
  - Arrive paused on open/refresh with a minimal translucent obsidian center Play button (`rgb(17 17 17 / 86%)`) and crisp monochrome pill badge (`GIF` / `Video`).
  - Bottom scrub bar (`rgb(15 15 17 / 92%)`, `border-radius: 999px`) appears only after first play, hides gently (`380ms` fade) while playing unless hovered, and stays visible when paused. Play/Pause sits cleanly inside the bar.
- **Pile badge:** A `22px` ink pill with a `2px` surface halo and tabular `11px`/`700` count on each pile's top-right corner, kept below the header. It's the only canvas badge outside the magenta spatial overlays and stays achromatic.
- **Style menu:** A `344px` dropdown from the selection bar with one line per section: an `11px` uppercase muted label on the left and a segmented control (`24px` options on `--ds-surface-muted`, the active one raised on `--ds-surface` with a `--ds-border-strong` ring) or a row of `18px` colour swatches on the right. Only sections that apply to the selection appear.
- **Frames:** White panel (`--ds-surface`; `--ds-dark-surface` on Dark Board) with a `--ds-border-strong` hairline and a plain `12px`/`600` DM Sans title in `--ds-ink-secondary` above the top-left corner, with no label tag. Titles keep their screen size at every zoom and truncate at the frame's width. Groups draw nothing; only a solid selection/hover outline and a faint hairline while working inside one.
- **Smart Selection Handles:** Pink `#e92784` vertical (`|`) / horizontal (`—`) gutter pills and center swap dots (`◉`) with white protective halos so they remain readable on both bright and dark photography.
- **Home Gallery:** Pure `#f6f6f4` canvas, quiet `#fafaf8` sidebar (`232px` wide), Helvetica display title, board thumbnails (whole board, letterboxed on the board's own background, `1px` hairline) with the monochrome tonal letter tile (`#efefe9`–`#e6e6e0`, micro-grid) as the fallback for boards not yet opened, and a hover `Open canvas` pill. Card title row: name (ellipsis), relative "Edited …" time, and a `28px` "⋯" menu button (Rename, Duplicate, Download backup, separator, Remove from Home in `--ds-danger`). A dashed `--ds-border-strong` "New board" card closes the grid. From six boards, a `220px` pill search field and a pill sort menu sit right of the section heading (`--ds-btn-h` tall). Privacy appears once, as the Local only pill.

---

## 7. Motion & Performance Rules

- **Ease-out standard:** `cubic-bezier(0.22, 1, 0.36, 1)` for entrances, hovers, and dialogs (`160ms–280ms`).
- **Gentle dissolve:** `380ms cubic-bezier(0.4, 0, 0.2, 1)` for hiding transient media overlays.
- **Camera flights:** Logarithmic zoom + quartic ease-out (`260ms`) driven by `requestAnimationFrame` (`src/boardCamera.ts`).
- **GPU compositing:** All canvas-tracked overlays use `transform: translate3d(...)`, never layout-triggering `left`/`top` per-frame mutations.

---

## 8. Maintenance Rules for Future Changes

Before adding or modifying any UI element in Board:
1. Check this document (`DESIGN_SYSTEM.md`) first and reuse existing `--ds-*` tokens.
2. Never introduce unapproved brand colors (purple, indigo, blue gradients) into application chrome; keep chrome achromatic and reserve `#e92784` strictly for spatial guides/handles.
3. Any new pill added to the top header or bottom bar MUST conform to `height: var(--ds-pill-h)` (`40px`) and `32px` inner buttons.
4. Test every new component in **both Light Board and Dark Board** modes and narrow viewports.
5. Update `DESIGN_SYSTEM.md` whenever a new durable token, component pattern, or layout rule is introduced.
