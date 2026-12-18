# Board

Board is a single-user-first infinite canvas for visual thinking, research, creative direction, moodboarding, and organizing ideas. The current prototype uses tldraw 5.6.2, React, TypeScript, and Vite.

## Versioning

Board follows semantic versioning (`major.minor.patch`). The canonical version is the `version` field in `package.json`; the interface and browser title always render it together with the product name, such as `Board v0.2.0`. Increment the patch for fixes, minor for backward-compatible features, and major for incompatible document or workflow changes.

## Board v1.11.1

- **Design-system dialogs & dropdowns:** Replaced all native browser `prompt`/`confirm` dialogs (New board, Rename board, Remove board, Rename page, Delete page) and all native `<select>` popups (Rename order, Tidy Fit, Take comparison FPS) with achromatic Board-styled Radix modals and dropdown menus across Light and Dark modes.
- **Desktop license activation:** Production Tauri desktop builds now open a local tldraw license activation screen (plus **License** in Home and **⋯ → tldraw license** in the board menu) so runtime license keys can be saved locally on desktop.
- **UI consistency & dark-mode polish:** Fixed dark-mode double-text when editing frame titles, Canvas Settings `Background` label overlap, Style panel 9-swatch single-row alignment, Draw stroke options `40px` capsule and `<kbd>` hint, dark-mode dialog labels and Layers lock icon visibility, Version History row stretching, floating selection bar overlap with open side panels and narrow viewports, on-canvas image name pill contrast, and removed unnecessary previous/next frame buttons from on-canvas video and non-steppable GIF scrub bars.

## Board v1.11.0

- The canvas uses the Explo_04 header and dock, compact Layers and Style panels, and the icon-first Arrange menu. Tidy previews grid, row, masonry and stack layouts before applying them.
- Video review, Cull and Compare open in dark workspaces. Video review shows a frame strip, transport and notes together. Compare takes shows a strip for each clip.
- History previews saved versions on a read-only canvas and marks items that were added later. The crop overlay uses white handles, thirds guides and aspect shortcuts. Empty canvases show the import actions in place.

## Board v1.10.0

- Outline, optional frame auto-grid, lasso selection, drawing presets and contextual arrow controls extend the sandbox canvas.
- Rename uses pattern tokens or find-and-replace, with a before-and-after preview. Images have a dedicated menu for transforms and inspection.
- Cull adds picks, rejects, ratings and a filmstrip. Compare images in rounds or synchronize two videos with a frame offset.
- Video review pins text and drawings to frames. History supports named versions and comparing what changed before restoring.

## Board v1.9.0

- Boards opens in a full-width gallery with larger previews, a compact header, and a solid New board tile.
- The canvas uses a bottom tool dock. Adjacent selected Layers rows join into a solid block. Number keys jump to top-level frames in reading order.
- Use P, X and U to pick, reject and clear flags on selected items. Use Shift+P for Pile. The board's Show filter can isolate picks, rejects or unflagged items.
- Select a video and open Video review from the selection bar. Set In and Out points to loop a range, step through frames, and leave notes pinned to a timestamp.

Board v0.3.0 adds a local Home and board registry. Each board receives an isolated tldraw IndexedDB persistence key; the original `board.document.tldraw.v1` document is automatically registered as the first board without moving its data.

Board v0.5.0 introduces a shadcn-inspired application shell built from editable local components, Radix primitives, and Lucide icons. Home, board cards, navigation, status indicators, the properties panel, license setup, and Miro import now share one polished design system without changing tldraw documents or local board storage.

Board v0.5.1 extends that design system into tldraw's native canvas controls: the page/action bar, drawing-tool dock, zoom controls, menus, tooltips, dialogs, and toasts now use Board's neutral tokens, rounded surfaces, focus states, and shadows while retaining tldraw's supported editor behavior.

Board v0.5.2 adds measured Miro import progress. Board reports the active phase, completed pages/images/items, weighted overall percentage, elapsed time, and a live remaining-time estimate that recalibrates from observed throughput instead of showing a fabricated fixed duration.

Board v0.5.3 extends the camera down to 0.5% with intermediate zoom steps and a fractional zoom readout. Huge Miro boards can fit in view without modifying imported coordinates, display dimensions, or original image resolution.

Board v0.5.4 corrects Miro shape fill mapping. The importer now considers `fillOpacity` and transparent RGBA/hex formats instead of treating every retained `fillColor` as visible. Regression checks cover both outline-to-outline and filled-to-filled directions.

Board v0.5.5 imports Miro sticky notes as native editable tldraw notes. Their text is preserved from either supported Miro content field, with note color, alignment, placement, rotation, and proportional size retained where possible.

Board v0.5.6 adds a stroke-width slider to the properties inspector for shapes, drawings, arrows, and lines. It maps cleanly to tldraw's four native stroke levels so documents remain compatible with the editor and exports.

Board v0.5.7 increases camera zoom acceleration for a more responsive Miro-like feel across mouse-wheel, trackpad pinch, and touch gestures while preserving the 0.5% minimum zoom range.

Project continuity is intentionally stored in the repository rather than relying on one chat:

- Product intent: [`PROJECT_BRIEF.md`](./PROJECT_BRIEF.md)
- Durable decisions: [`DECISIONS.md`](./DECISIONS.md)
- Verified status and planned work: [`ROADMAP.md`](./ROADMAP.md)
- Instructions for future Codex sessions: [`AGENTS.md`](./AGENTS.md)

Board v0.6.1 plays animated images from their original media and displays a static frame while paused.

Board v0.6.2 removes the Properties sidebar and expands the canvas to fill the workspace. Existing boards still load their saved canvas settings.

Board v0.6.3 shows the version beside the product name on Home and in the canvas, including on mobile.

## Board v1.0.0

Paste an image or a single HTTP(S) link on the canvas. Hover over a video timeline to preview a frame without seeking. Playback of MP4, MOV and WebM depends on the system decoder. Select a GIF and press Left or Right to step frames.

Open **Version history** beside Backup to save or restore the document. Board keeps up to 50 versions locally, saving changed documents on open, every ten minutes during editing and when the tab is hidden. A restore first saves the current state and resets session undo. History stays in this profile. Export a portable backup before clearing site data or moving devices.

## Board v1.0.1

GIF and MP4 playback controls now keep Play/Pause inside the bottom player bar (removing the floating corner pause button while playing). The player bar appears only after first play, gently reveals on hover while playing, and stays visible when paused for scrubbing and frame stepping.

Image organization and navigation additions:
- **PureRef-style shortcuts:** `Ctrl/⌘ + ←/→/↑/↓` pushes selected items cleanly toward an edge without overlapping; `Ctrl/⌘ + Alt + ←/→` and `↑/↓` normalize width/height; `Ctrl/⌘ + Shift + ←/→` and `↑/↓` stack horizontally/vertically; `Ctrl/⌘ + P` tidies the selection or auto-layouts the board.
- **FigJam-style Smart Selection:** Select 2+ items to drag pink horizontal (`|`) and vertical (`—`) gutter handles to adjust spacing uniformly (hold `Shift` for 8 px steps), or drag pink center dots (`◉`) to swap/reorder across rows, columns, grids, and multi-column masonry boards without overlaps.
- **Smooth `Ctrl/⌘ + 0` camera flight:** Centers and zooms up close on the current selection (or fits the board when nothing is selected) using logarithmic zoom interpolation and reduced per-frame overlay/toolbar work.

## Board v1.0.2

Introduces Board's unified **Quiet Swiss Gallery** design system (inspired by Cosmos.so) documented in [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) and implemented end-to-end in `src/designSystem.css`:

- **Full-bleed canvas & `40px` chrome grid:** Every top-bar, selection-bar, and camera/history capsule shares an exact `40px` height with `32px` inner circular buttons and `1px` hairline borders.
- **Slim left monochrome icon rail:** Single-column `44px` floating tool rail with subtle tool/media divider and instant hover tooltips.
- **Achromatic chrome everywhere:** Harmonized Home, dialogs, Layers/Tags/Similar drawer, Minimap, Rich Link & YouTube cards, Focus View, Present Mode, import progress bars, tldraw popovers, and full Dark Board mode (including Radix portals), reserving magenta (`#e92784`) strictly for spatial guides and Smart Selection handles.
- **Self-hosted variable typography:** Bundles `@fontsource-variable/dm-sans` (`wght` + `opsz` optical sizing, Regular `400` + Bold `700`) offline for web, desktop, and Site builds, with opaque ClearType-safe chrome surfaces for crisp Windows and macOS rendering.

## Board v1.0.3

Fixes from a full code review, focused on safety and preserving work:

- **Safer embeds and links:** Link cards only play embeds from the supported players (YouTube, Vimeo, Figma, Loom, Spotify, SoundCloud) over `https`, inside a sandboxed frame, and only open `http`/`https` links, even when a board comes from a backup, the cloud or a paste.
- **Safer Miro import:** Miro text is read from an inert copy of its HTML, so nothing in a Miro board can load or run in Board.
- **Desktop content security policy:** The desktop app only runs its own scripts and only frames the supported players.
- **Cloud conflicts keep your work:** Choosing **Use latest cloud versions** keeps your edits on this device as a separate "(local copy)" board, which syncs as its own cloud board, and adds the cloud version beside it.
- **Site build on Windows:** The packaged Site now serves its scripts, styles and fonts correctly when built on Windows.

## Board v1.1.0

A design pass to make Board feel finished:

- **Floating selection bar:** The selection bar (count, Arrange, Crop, Focus, Download, Duplicate, Delete) now floats just above whatever you select, like tldraw's own toolbars. It flips below when the header is in the way, follows the canvas as you pan and zoom, and hides while you drag or resize. It replaces tldraw's separate image toolbar, so there is one set of controls.
- **Canvas text in DM Sans:** New text, sticky notes and labels use Board's interface typeface instead of tldraw's handwriting font. Existing shapes keep their font.
- **Board thumbnails on Home:** Each board card shows a picture of the board, kept up to date as you edit. Boards you haven't opened since updating show the letter tile until their next visit.
- **Home on narrow windows:** Home now uses the full width below 900 px instead of squeezing into a narrow column.

## Board v1.2.0

Groups now work as glue: the items in a group move and scale together, and nothing extra is drawn on the board.

- **Clearer selection bar:** A selected group reads **Group · 4 items** and has an **Ungroup** button. Several selected items get a **Group** button. Ctrl+G and Ctrl+Shift+G (⌘ on Mac) still work.
- **Arrange inside a group:** With one group selected, Tidy into grid (Y), Grid settings, Match size, Sort, Align, Distribute, Stack and Crop apply to the items inside it, and the group stays together. The pink spacing handles also appear between the grouped items. When a group is selected together with other items, it still moves as one unit.
- **Quieter outlines:** A group's hover and selection outline is solid instead of tldraw's dashed box, so it no longer looks like a frame.
- **Working inside a group:** Double-click an item to step into its group. The bar reads **1 selected · in group** and a faint line marks the group's edge. Esc steps back out.
- **Click a swap dot to select:** Clicking (without dragging) the pink swap dot at the centre of an item now selects that item, as clicking the item would.

## Board v1.3.0

Frames are now Board's visible, named sections, and Present mode is gone.

- **Present mode removed:** The Present button and its slideshow controls are gone. Frames stay on the board as sections.
- **Frame selection bar:** A selected frame reads **Frame · 4 items** (or **Frame · empty**) and has **Rename**, **Fit to contents** and **Remove frame, keep contents** buttons. The bar now floats above the frame's title instead of covering it.
- **Arrange inside a frame:** With one frame selected, Tidy into grid (Y), Grid settings, Match size, Sort, Align, Distribute, Stack, Crop, Download and the pink spacing handles work on the items inside it, as they do for groups. If the arranged items would spill past the frame's edge, the frame grows to the right or down so nothing gets cut off. It never shrinks on its own.
- **Readable titles when zoomed out:** Frame titles stay the same size on screen at any zoom instead of shrinking below about 30%. Long titles are still cut off at the frame's width.
- **Quieter look:** Frames are a white panel (dark grey on a Dark Board) with a hairline edge and a plain title above, in Board's typeface, instead of tldraw's label tag.

## Board v1.4.0

A **Style** menu brings back styling, which had no controls since the UI redesign. It sits in the selection bar next to Arrange and only shows what applies to what you've selected:

- **Colour:** nine muted colours (black, grey, white, red, orange, yellow, green, blue, violet). Other colours, for example from a Miro import, still show when selected.
- **Shapes:** Fill (none, tint, solid, hatched), Outline (solid, dashed, dotted, hand-drawn), Size, and Shape (rectangle, ellipse, triangle, diamond, hexagon, star, cloud, arrow).
- **Text and sticky notes:** Size, Typeface (DM Sans, serif, mono, hand-drawn) and alignment.
- **Connectors:** Route (arc or elbow) and the start and end arrowheads. **Lines:** straight or smooth.
- **Frames:** Background (white, none, or a soft tint of the chosen colour) and Title (small label or large heading). Picking a colour for a frame tints it.
- **Opacity** for everything, including images.

Each choice is one undo step and also becomes the style for the next thing you draw. Styling a group styles everything inside it.

## Board v1.5.0

**Piles:** a group can collapse into a messy stack of its items and spread back out.

- **Pile up:** Select a group, or several loose items, and click **Pile up** in the selection bar. The items gather into a stack around the group's centre with small random tilts, the largest at the bottom so smaller ones stay visible. Loose items are grouped and piled in one step.
- **Spread:** A selected pile reads **Pile · 6 items**. Click **Spread pile**, or the count badge on the pile's corner, to put every item back exactly where it was, relative to wherever the pile is now.
- A pile moves, resizes and styles as one unit. Arrange and the spacing handles leave it alone until you spread it.
- Piling and spreading animate, each is one undo step, and piles survive reloads, backups and sync.

## Board v1.5.1

- **P shortcut for piles:** Press **P** to pile the selected group or items, and **P** again to spread a selected pile. The Pile up and Spread buttons and the pile badge show the shortcut in their tooltips.

## Board v1.5.2

- **G shortcut for groups:** Press **G** to group the selected items, and **G** again to ungroup a selected group (or pile). With nothing to group, G still picks the Shape tool, as before. Ctrl+G and Ctrl+Shift+G (⌘ on Mac) still work. Tooltips and the Arrange menu show G.

## Board v1.6.0

**Home polish:** a calmer Home that scales past a handful of boards.

- **One privacy indicator:** the "Local-first" badge and the sidebar "Private workspace" card are gone; the **Local only** pill next to the buttons says it once.
- **Relative times:** cards read "Edited just now", "Edited 2 hours ago", "Edited 3 days ago", then a date. Hover for the exact time.
- **Card menu (⋯):** Rename, **Duplicate**, **Download backup** and Remove from Home, instead of the always-visible Rename and Delete buttons. Duplicate copies the whole board, media included, as "Name copy". Download backup works from Home without opening the board.
- **Search and sort:** with six or more boards, a search box filters by name (Escape clears it) and a sort menu switches between Last edited, Name and Date created. The sort choice is remembered.
- **New board card:** a dashed "New board" card closes the grid.

## Board v1.6.1

**Cleaner Layers panel:**

- Items have readable names: "Image", "Drawing", "Rectangle", "Arrow" instead of "tldrawFile" or "geo (pe:a1)". Real file names and text still win. Search matches these names too.
- Each kind of item has its own icon.
- The tabs read Layers, Search and Similar on one line, with steady weights.
- Filters only list kinds that are on the page, stay on one row, and fade at the edge if they scroll.
- Lock buttons show on hover, on selected rows and on locked items, instead of on every row.

## Board v1.7.0

**Dotted canvas and Canvas menu:**

- Every board now has a FigJam-style dot grid. When you zoom out, every other dot fades away, so the dots never crowd together.
- The new **Canvas** button (grid icon) in the header sets, per board:
  - **Background:** Paper (default), White, Warm, Cool, or Dark. Dark replaces the old moon button.
  - **Pattern:** Dots (default), Lines, or None.
  - **Spacing:** Small (10), Medium (20) or Large (40). The dots and grid snapping share this spacing, so snapped items land on dots.
  - **Snap:** To grid, or Off. The pattern and snapping are now independent.
- Canvas settings aren't edits: undo doesn't change them, and they're kept with the board.

## Board v1.7.1

- **Gentler dot grid:** the dots are smaller (1.5 px) and lighter, and stay further apart when you zoom out (at least 18 px on screen), so the canvas reads as quiet paper. Lines are lighter too.

## Board v1.7.2

- **Moon button is back** in the header for one-click dark and light. Dark is still in the Canvas menu too.
- **New boards start with snapping off**, as in FigJam. Turn it on under Canvas → Snap. Existing boards, restored backups and duplicates keep their own setting.

## Board v1.7.3

- **Backgrounds follow Light and Dark mode:** the Canvas menu has a **Mode** row (Light / Dark, the same switch as the moon button). The Background row shows colours for the current mode: Paper, White, Warm, Cool in Light; Charcoal, Graphite, Warm, Cool in Dark. Each board remembers one colour per mode, so switching back and forth keeps both.
- Home thumbnails use the board's actual background colour.

## Board v1.7.4

- **Frame selection:** select some items and press **Shift+F**, the frame button in the selection bar, **Arrange → Frame selection**, or right-click → **Frame selection**. The new frame wraps them with even padding and opens its title so you can name it straight away.
- **Neighbours make room:** items around the new frame slide out of the way so nothing sits on its border or under its title, and items they bump into move along with them. Piles stay piled. One undo puts everything back.
- **Scattered picks get tidied:** if the selected items are spread far apart, they're packed into a neat grid before framing, so the frame isn't mostly empty.

## Board v1.8.0

- **Item & batch naming (`Tab` / `F2`):** Select one item or a whole row/grid and press **Tab**, **F2**, or the rename icon in the selection bar to name them in reading order with a configurable suffix (`_01`, `-001`, `A`, custom start number). Custom names carry into downloads (`<name>.<ext>`), Search, Layers, Sort by Name, and Focus View. Unnamed media items fall back to showing their original filename; click any on-canvas name pill once to edit inline.
- **Names & Labels toggles (`Shift+N` / `Shift+L`):** On-canvas name pills render at 20% pill opacity with 100% crisp text and default to **Hover** (switchable to **Hover / Always / Off** under **Canvas → Names**). **Shift+N** toggles names straight between Always and Off; **Shift+L** toggles the top-right `VIDEO` / `GIF` labels On and Off.
- **Frame-by-frame video scrubber & persistent pauses:** Removed Chrome's duplicate native video controls and the hover thumbnail preview in favor of a single, coalesced frame-by-frame scrub bar with `<` / `>` and `←` / `→` frame stepping, fixed-width monospace timecode, centered pill sizing, clean hide on pause-leave, and suppressed center Play button while hovering the player bar or multi-selecting for Figma-style swap drag. Paused video timestamps and GIF frames persist across reloads and sessions.
- **Video cropping & smart still capture:** Double-click any video (or open **Crop → Freeform crop**) for 8-handle interactive edge/corner cropping and inner panning, plus **Crop** menu presets (`1:1`, `16:9`, `4:3`, `4:5`, `Circle`, `Reset`). Grabbing a still frame names it `<video>_F#`, honors the video crop, drops into the first open side (**Right → Bottom → Left → Top**), and plays a crisp camera-shutter flash.
- **Autoplay visible media:** The bottom-right play-circle toggle now plays all visible videos and GIFs on screen (muted, up to 24 closest to center), fills solidly when ON, and cleanly pauses everything (saving paused frames) when toggled OFF.
- **Layers drag-to-reorder & reliable Delete:** Grab any row in the Layers panel to drag it up or down with smooth neighbor displacement, or use **Front / Up / Down / Back** with FLIP slide animations. **Delete** / **Backspace** now works reliably across the canvas, Layers panel, and after interacting with media sliders.
- **Enhanced `Ctrl+C` / `Ctrl+V` media clipboard:** In the browser, `Ctrl+C` on an image, GIF, or video writes both Board's native data (preserving full video/GIF/image, custom name, crop, and paused frame when pasting into Board) and `image/png` (or current paused frame) for pasting into other apps. In the Tauri desktop app, `Ctrl+C` stages the untouched original files with their custom names onto the native Windows (`CF_HDROP`) / macOS (`NSPasteboard`) file clipboard.

## Portable backups

Open a board and select **Board backup → Download backup**. The dated `.board` file contains the editable canvas, its settings, and the original bytes of locally stored or embedded media. Save it in a private folder such as Dropbox. From **Home → Restore backup**, select the file to create a separate board in the current browser. Each transfer uses the file you select.

## Cloud workspace sync

Board v0.9.0 uses the private Site sign-in for workspace synchronization. Open the new release in the original desktop browser to transfer the existing tldraw license and upload local boards. Other devices retrieve the license and boards after signing in with the same Site account.

The Sites Worker stores revision-checked board documents and content-addressed media in its private R2 binding, `BUCKET`. The existing `BOARD_SYNC_ENCRYPTION_KEY` secret encrypts the workspace license at rest. Local browser copies and portable backups remain available. Dropbox-only copies can be migrated by restoring an existing portable backup on the desktop.

Board v0.9.1 transfers up to three media files in parallel and shows progress while syncing.

Board v0.9.2 accepts identical saved revisions and offers **Keep both versions** on Home when local and cloud edits differ.

Board v0.9.3 automatically merges edits to different records when a shared revision is available. Conflicting edits to the same record and older conflicts without a shared revision remain protected.

Board v0.9.4 lets you replace conflicting local copies on Home with the latest cloud versions. The previous local documents remain recoverable in that browser.

Board v0.9.5 refreshes the whiteboard with lavender controls, a dark floating tool dock, a warm default canvas, and matching dialogs.

Board v0.9.6 puts page management in the board header and replaces the default drawing dock and quick actions with a labeled tool rail, a selection card, and separate view and history controls.

## Requirements

- Node.js 24 (the baseline was verified with `v24.22.3`)
- npm 11 (the baseline was verified with `11.19.1`)

## Local setup

```bash
npm install
npm run dev
```

Open <http://localhost:5173> in a browser. The development server listens on all interfaces so it can also run inside a remote development environment.

## Production build

```bash
npm run build
npm run preview
```

The generated production files are written to `dist/`.

## Baseline scope

This prototype supports tldraw canvas tools, a Board-owned interface, multiple locally persisted boards, configurable canvas appearance, controlled GIF/MP4 playback, and read-only Miro import for text, labeled shapes, sticky notes, frames, images, and fallbacks for unsupported items. It does not yet include portable backup/restore, accounts, collaboration, cloud synchronization, or AI features.

The active document uses tldraw's supported local persistence under `board.document.tldraw.v1`, backed by IndexedDB so image assets are not constrained by localStorage's small quota. The earlier Excalidraw storage record is left untouched as a rollback artifact.

Browser-local data belongs to the current browser profile. Clearing site data removes it. Large image collections still need IndexedDB-based storage and portable backups before this is considered dependable storage.

Dependency versions are pinned in `package.json` and fully resolved in `package-lock.json`.

## Licensing

The project uses a tldraw hobby/evaluation license supplied by the user at runtime. The license is encrypted in the signed-in Site workspace and cached in the browser. It is never committed to source. The tldraw dependency is pinned in `package.json`; review its current upstream terms before future major upgrades.

## Source baseline

The project began from the official tldraw Vite baseline, briefly evaluated Excalidraw, and returned to current tldraw after the user obtained a hobby/evaluation key:

- React + TypeScript + Vite
- Full-screen tldraw canvas
- Solid, neutral default shapes
- Portuguese interface
- Automatic local saving in the versioned Board document format

## Desktop development branch

Use Node, npm and Rust with Tauri 2 platform prerequisites. Run `npm ci` then `npm run app:dev` with port 5173 free. Use `npm run app:build` for packaging. The desktop shell uses local webview storage. Transfer a board with a .board backup. Site sign-in and file-based desktop storage remain pending.

With Vite running, open `/stress.html?sizes=1000,5000,10000&gpu=1` for synthetic JPEG tests or set gpu=0 for the baseline. Record the engine, viewport, image count and each camera phase. The stress page uses temporary data and is excluded from ordinary builds. See ROADMAP.md for measurements.

The desktop branch allows 50,000 shapes per page. Board uses WebGL2 below 50% zoom for 500–21,504 untransformed top-level JPEGs beneath any annotations. Other layouts, unavailable WebGL2 and preview failures use standard rendering. The shape limit describes capacity, not a measured speed guarantee. Local development and Tauri show “Local only” and skip Site sync.
