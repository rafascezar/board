# BOARD — Development Roadmap

**Project status:** Active private prototype with local-first storage and a private Sites deployment.
**Brand exploration:** Five Board logo studies reviewed in desktop Chrome. Each opens a symbol preview with four icon sizes. Pinwheel selected. Verified the mark in the live home and canvas headers and reviewed the identity sheet in Chrome. Native icon installation remains open. Six alternative motion identities tested for playback and pause in Chrome. Board remains the app name. Six Lighttable concepts reviewed in desktop Chrome with interactive contact sheets. No app rename applied. Six Swiss Lighttable studies checked for desktop wordmark fit and playback in Chrome. Series 03 adds six whiteboard identities. Dragging, adding and editing notes, and reset were verified in desktop Chrome. Series 04 explores custom lettering and gesture icons. Desktop Chrome checks covered drawing, undo and icon sizes in six previews. LT studies cover slide mounts, pen strokes and Board frames. Checked 18 detail views and six square frame bounds in Chrome. Verified six full-size Trace logos alongside the icon grid at 1512 × 982. Verified 36 Swiss studio variations in Chrome and the counterclockwise Framing rotation in Onlook. Verified independent type and pen controls and reset across six Lasso studies in desktop Chrome. Reviewed the Lighttable research board with six studio examples, seven principles and three directions in Onlook. Verified the four uncropped references and captions in Visual notes. Reviewed 24 Lighttable identities across four directions in desktop Chrome. Checked the Red Pencil preview in Board Home and Canvas and replay on all six Living Canvas marks.

**Working name:** Board  
**Goal:** Reliable single-user FigJam-style creative canvas, with early high-fidelity Miro migration.

**Current release:** Board v1.8.0 adds batch & inline item naming (`Tab` / `F2`, configurable sequential suffixes, single-click pills, `Shift+N` / `Shift+L` toggles), a single frame-by-frame video player with persistent paused video & GIF frames, interactive & preset video cropping, smart `<video>_F#` still capture with camera-flash animation, Autoplay Visible media, smooth drag-to-reorder Layers, reliable `Delete`/`Backspace`, and enhanced browser + desktop `Ctrl+C` / `Ctrl+V` media clipboard. Board v1.7.4 added Frame selection (Shift+F). Board v1.7.3 gave Light and Dark mode their own background palettes. Board v1.7.2 brought back the moon button and starts new boards with snapping off. Board v1.7.1 softened the dot grid. Board v1.7.0 added a FigJam-style dot grid by default and a Canvas menu (background colour incl. Dark, Dots/Lines/None, spacing, snap). Board v1.6.1 cleaned up the Layers panel (readable names, per-kind icons, one-line tabs and filters, hover-only locks). Board v1.6.0 polished Home. Board v1.5.0–1.5.2 added piles (`P`) and group toggle (`G`).

Durable product and engineering choices are recorded in `DECISIONS.md`. Repository continuation instructions are in `AGENTS.md`.

## Current implementation snapshot

Shipped and in active use:

- Portable single-board backup and restoration, including local and embedded media. Automated round-trip verified against the tldraw IndexedDB layout with synthetic media; real-device validation is pending.
- Multi-board Home with isolated local persistence and refresh restoration.
- tldraw canvas with a Board-owned shadcn-style application shell and canvas-control theme.
- Read-only Miro API analysis/import with pagination, retry handling, frame-relative coordinate conversion, editable text/shapes/frames, and original image downloading where the API permits it.
- GIF and MP4 media controls, paused-on-open behavior, configurable background/grid, and a 100 MB per-file application limit.
- Phase-aware Miro analysis/import progress with live percentage and remaining-time estimates.
- Extended 0.5%–800% camera range with fractional zoom display for huge imported boards.
- Opacity-aware Miro shape fill mapping with outline/filled regression checks.
- Editable native sticky-note import with text-field fallback and approximate Miro styling.
- Board-owned Style menu in the selection bar (v1.4.0); the earlier stroke-width slider no longer exists.
- Private Sites deployment with runtime-only tldraw license entry; no license key, Miro token, or user board data is stored in source.

Highest-priority gaps:

1. Validate a real Miro board backup on PC, MacBook, and iPhone using Dropbox for manual transfer. Then evaluate automatic synchronization.
2. Automated import fixtures and coordinate/media regression tests.
3. Formal storage-limit and image-persistence testing in a clean browser profile.
4. Improve remaining Miro fidelity issues: nesting, connectors, rotations, layers, and unsupported item reporting.
5. Run a complete regression pass after each major canvas/UI change.

> **Status conventions:** `[ ]` not started · `[x]` verified complete. Check items only after testing, not merely after code is written. Version numbers are proposed milestones, not release promises.

## Milestone 0 — Foundation and baseline

**Goal:** A running editor in a private repository.

- [x] Create private `rafascezar/board` GitHub repository and preserve the complete commit/tag history.
- [x] Initialize app from **current official tldraw starter** with React, TypeScript, and Vite (or confirm starter's actual supported setup).
- [x] Pin/record dependency versions and confirm applicable tldraw license/watermark requirements.
- [x] Document local setup and commands (`README.md`).
- [x] Confirm local development server starts.
- [x] Confirm production build runs without errors.
- [x] Commit an untouched, functional baseline.

**Acceptance:** App opens with stock tldraw editor and standard interactions; anyone with repo access can reproduce setup from README.

**Verification note (2026-11-24):** The official `create-tldraw` 5.6.2 CLI was attempted first but could not download its `basic` starter in this environment. The same official `tldraw/vite-template` source was cloned directly instead. The project now builds at v0.5.1 with zero production dependency vulnerabilities. The complete history and version tags are mirrored to the private `rafascezar/board` GitHub repository.

### Engine portability prototype — 2026-11-23

The project briefly used an Excalidraw prototype, then returned to tldraw 5.6.2 after the user obtained a hobby/evaluation key. The key is entered at runtime and remains browser-local.

- [x] Evaluate Excalidraw and return to tldraw for stronger Miro-like text and labeled-shape semantics.
- [x] Use solid, neutral defaults to reduce the hand-drawn appearance.
- [x] Introduce a versioned Board document envelope with neutral object records.
- [x] Preserve the earlier Excalidraw local record as a rollback artifact; use a separate tldraw IndexedDB persistence key.
- [x] Verify a created object survives a browser reload.
- [x] Confirm the production build succeeds.
- [ ] Validate image persistence and browser storage limits before claiming Board 0.1 storage acceptance.

## Board 0.1 — Dependable personal canvas

**Goal:** Make something usable for real moodboarding before touching the visual design.

- [ ] Pan, zoom, select, multi-select, move, resize, duplicate, group.
- [ ] Add/edit text, shapes, sticky notes if supported, connectors/arrows, freehand strokes.
- [ ] Paste and drag/drop multiple local images; verify correct dimensions.
- [ ] Undo/redo, practical keyboard shortcuts.
- [x] Automatic local persistence and recovery after browser refresh/restart.
- [ ] Confirm imported image *bytes*, not just references, survive restart.
- [ ] Export a portable board backup including images/assets.
- [ ] Reimport that backup and compare objects, image quality, and layout.
- [x] Document storage limits and what happens if browser data is cleared.
- [ ] Run production build and smoke tests.

**Acceptance scenario:** Paste at least 20 images, add text/shapes/connectors, rearrange and group, close the browser, reopen, and recover all objects with images intact. Export backup; restore it in a clean browser profile or second machine and confirm fidelity.

**Guardrail:** Keep default tldraw interface; no AI, account system, or custom styling.

## Board 0.2 — Miro import proof of concept

**Goal:** Validate high-fidelity editable migration on **one real board**.

### Discovery
- [x] Obtain one representative Miro board with legitimate user access (ideally images, texts, frames, arrows, shapes).
- [x] Review latest Miro API permission and access requirements and actual item/media endpoints.
- [x] Inventory source object types and image access through the live API analysis pass.
- [x] Choose the read-only Miro API as the documented first route; retain `.rtb`/PDF exports as comparison and fallback artifacts.

### Implementation
- [x] Build a read-only source extraction module; never alter the Miro board.
- [x] Convert supported objects to typed tldraw objects/assets.
- [x] Copy accessible original image files into Board-managed tldraw assets; report placeholders and image failures.
- [ ] Preserve global position/size and overall layout with reasonable tolerances.
- [ ] Reconstruct text, frames, simple shapes, and connectors where feasible.
- [x] Emit an import summary covering imported items, original images, placeholders, coordinate fallbacks, and the first image error.
- [ ] Allow user to inspect result before keeping it as a new board.
- [ ] Add automated tests for mappings and coordinate conversions.

**Acceptance:** One real board imports with every source item accounted for (converted, approximated, or reported unsupported), images rendered at available original quality, and key elements editable. Visual comparison and explicit known limitations are documented. **No unsupported claim of 100% fidelity.**

**Decision gate:** If standard Miro API cannot access critical image data, investigate permitted alternatives before promising full import.

## Board 0.3 — Robust migration and large-board testing

**Goal:** Make import trustworthy across real-world boards.

- [ ] Test at least three representative boards, including a large image-heavy board.
- [ ] Handle pagination, retries, bounded asset downloading, API limits, and partial failures.
- [ ] Improve coordinate, rotation, scaling, layers, and frame nesting fidelity.
- [ ] Identify and handle supported Miro item variants explicitly.
- [ ] Ensure imports remain responsive with hundreds of images.
- [ ] Add cancel/retry; clear phase-aware progress and error reporting is implemented.
- [ ] Add import regression fixtures using properly authorized/sanitized data.
- [ ] Ensure backup/export can move imported boards without Miro access.

**Acceptance:** Repeatable imports do not silently lose objects; asset integrity and spatial fidelity survive save/reopen/export/reimport. Known limitations are visible to the user.

## Board 0.4 — Original interface

**Goal:** Make the app feel purpose-built without undermining the editor.

- [x] Set interaction/UI direction from real usage friction and iterative user feedback.
- [x] Introduce compact, restrained toolbar and navigation in a shared shadcn-style visual system.
- [x] Remove the permanent Properties sidebar and give the canvas the full workspace width.
- [ ] Support accessible focus, keyboard navigation, readable controls, and clear state.
- [ ] Test pasted images, selections, transforms, arrows, undo, persistence, and Miro imports after each UI change.
- [ ] Test on target desktop browser(s).

**Acceptance:** Clean professional interface; all previously verified behaviors remain working.

## Board 0.5+ — Refinement / optional capabilities

Consider based on actual use, not enthusiasm alone:

- [x] Better media handling for GIF and MP4 playback, including paused-on-open behavior and direct controls.
- [x] Multiple-board Home and isolated per-board local persistence.
- [ ] Multiple-board search, templates, and richer exports.
- [ ] Spatial annotations and more advanced creative-direction workflows.
- [ ] Optional cloud sync/backups, with explicit cost and privacy review.

## Later milestone — AI canvas commands

**Goal:** Natural-language control of selected board objects.

- [ ] Define structured editor-command schema with validation and scope limits.
- [ ] Build deterministic command execution over tldraw Editor API.
- [ ] Support selection-aware actions: align, group, label, arrange, move, annotate.
- [ ] Add a visible **preview → approve → apply** step.
- [ ] Support undo/reversal and explain which objects were changed.
- [ ] Only then investigate vision-based reference classification, clustering, and AI layout.
- [ ] Document API keys, privacy, cost, and opt-in requirements before external model usage.

**Acceptance:** Controlled, inspectable edits with undo; no silent destructive changes.

## Engineering quality gates (every milestone)

- TypeScript/build checks pass.
- Relevant tests or a documented manual smoke test pass.
- Existing boards and assets remain backward-compatible, or a migration path exists.
- No accidental paid services or deployment.
- No unverified success claims.
- Changes committed with a concise summary; relevant docs updated.
- New lasting product or architecture decisions recorded in `DECISIONS.md`.

## First Codex task (copy into Codex)

> Read `PROJECT_BRIEF.md` and `ROADMAP.md`. Implement **Milestone 0 only**. Check whether a repository already exists before creating files or initializing anything. Use the current official tldraw starter, keep stock UI, document setup, verify basic editing and production build, and commit the baseline. Do not implement Miro migration, redesign the UI, add AI, deploy, or invoke paid APIs. Report the commit, versions, commands run, test results, and any blockers. If GitHub access or local setup is unavailable, explain exactly what is missing without claiming the milestone is complete.

---

*Update checkboxes only after verification. This document is a roadmap, not a claim of implementation.*

## Desktop experiment · 2026-12-14 · desktop-shell

Recorded Chromium results on the Intel Mac, in fps, with 10,000 generated JPEGs. These measure the stress page. The slowest v2 frame took about 50 ms.

| Camera move | Stock | GPU v1 | GPU v2 |
| --- | ---: | ---: | ---: |
| Whole page | 0.3 | 38 | 60 |
| Pan at 100% | stalled | 50 | 59 |
| Pan at 20% | 34 | 60 | 60 |
| Zoom out and back | 13 | 24 | 58 |

At 5,000 images v1 raised whole-page speed from 0.9 to 43 fps and zoom from 12 to 34. Both 1,000 and 5,000 reached 57–60 fps in v2. The second pass streams medium previews and skips repeated image culling below 50% zoom. Verify WebKit and Windows independently, then test mixed boards, persisted images, bulk import and memory. Existing v0.9.6 tools cover core editing, frames, paused media, backups and Miro import. Surface grouping, alignment and distribution in Board controls.

### Intel Mac follow-up · 2026-12-14

Tauri release-mode stress page at 1440 × 872, 2× scale, 10,000 synthetic JPEGs, GPU v2 at checkpoint e6b0cb3. Generation took 69.4 seconds and placement to first frame took 11.7 seconds.

| Camera move | fps | p95 ms | worst ms |
| --- | ---: | ---: | ---: |
| Whole page | 60 | 19 | 44 |
| Pan at 100% | 52.6 | 25 | 157 |
| Pan at 20% | 56.3 | 25 | 138 |
| Zoom out and back | 57.7 | 23 | 135 |

Zoom passed. Close-up stalls need work. Separately, an isolated Chromium Board session accepted 4,001 shapes sharing a test JPEG. Verified visible previews at 20%, native rendering at 100% and fallback after rotation. Undo restored previews. The web build and normal Intel Mac executable build passed. Windows and large mixed-media documents still need testing.

### Page 1 Action plan · Phase 1 in progress

On Mac in Chromium, four scattered rectangles became a 2 × 2 grid with Y. Checked Align left, horizontal stacking and distribution controls, grouping, ungrouping and the snapping toggle through Arrange. The web build passed. Grid cells use the largest selected bounds plus a 24 px gap. Next verify a mixed image drop against the two-keystroke criterion, add columns/gap/fit settings and pink distance guides, and check sections move with their contents. Phase 0 remains open for desktop sync and Windows verification when hardware is available.

### Phase 1 · Mixed drop and grid settings verified

Chromium on Mac accepted one synthetic drop of six differently sized JPEG, PNG and WebP files. All six stayed selected. Y produced three columns and two rows in one keystroke. Arrange → Grid settings applied two columns and 16 px gaps with equal cells, compact cells and proportional width matching for unrotated images. Undo restored positions and sizes after each layout. The app build passed. Next check section movement and add pink guides with distances. Windows validation remains deferred.

### Phase 1 complete · 2026-12-14

In Chrome on Mac, dragging three shapes showed pink alignment lines and two 100 px gap labels. Snapping defaults on when unset. Arrange → Snap to shapes preserves the user's preference. A pointer drag moved a frame, image and note by (100, 60) while an outside image stayed fixed. Undo and redo restored the expected coordinates. The app build passed.

GPU regression check at 20% zoom with 500 shapes sharing a synthetic JPEG confirmed preview activation, page-wide standard rendering when an image entered a frame, and preview restoration on undo. This verifies switching behavior. The earlier 10,000-image fps results apply to the synthetic flat grid. Framed-board throughput, close-up stalls and Windows remain open. Phase 2 starts with folder drops, instant placeholders and progress for 500 photos.

### GPU checklist audit · 2026-12-14

Page 1 now marks verified results individually across the baseline, first GPU pass and engine decision. The mixed-media editing check above 4,000 shapes remains pending. The 4,001-shape run reused a single JPEG, and the mixed-format drop used six files. Framed-board throughput also needs a separate measurement.


### Phases 2–5 implementation pass · 2026-12-14 · desktop-shell

Implemented all planned features across Phases 2, 3, 4, and 5 on `desktop-shell` and verified clean TypeScript checking and production bundling (`npm run build` → `tsc && vite build && node server/package-site.mjs` passed in 1.78s):

- **Phase 2 (Tons of images in):**
  - Whole-folder drag-and-drop (`webkitGetAsEntry` recursive traversal) and folder picker (`src/folderImport.ts`) with batched instant placeholders, neat grid placement, bounded concurrent hydration, and a non-blocking cancelable progress bar.
  - 3-tier Rust preview pipeline (`sm: 96px`, `md: 384px`, `lg: 1280px`) and content-addressed disk media store under `app_data_dir/media/` (`src-tauri/src/media_store.rs`), bridged via `src/desktopMedia.ts` with IndexedDB 3-tier fallback in web mode.
  - Upgraded WebGL2 `src/gpuImageLayer.tsx` to 3 zoom-aware texture atlases (`SMALL`, `MEDIUM`, `LARGE`) supporting JPEG, PNG, and WebP previews.
- **Phase 3 (GIF, MP4 & links):**
  - Frame-accurate WebCodecs `ImageDecoder` GIF controller (`src/gifDecoder.ts`, `src/BoardImageShape.tsx`) with frame stepping (`-1f`/`+1f`), timeline scrub bar, and loop toggle.
  - Scrub bar under MP4 videos and GIFs on top of Board's paused-on-open play/pause controls (`src/BoardMediaOverlay.tsx`).
  - Rich link cards and full-HD YouTube cards (`maxresdefault.jpg` with `hqdefault.jpg` fallback) that play inline on click (`src/BoardLinkCardShape.tsx`).
  - Fullscreen Focus View lightbox (`src/FocusView.tsx`, shortcut `Space`) with Left/Right arrow navigation, zoom toggle, download original, and grab-a-still.
- **Phase 4 (Power tools):**
  - Layers panel (`src/BoardPowerPanels.tsx`) with type filtering, lock/unlock, and z-order front/back controls.
  - Interactive floating Minimap (`src/BoardMinimap.tsx`, shortcut `M`) with click/drag panning and zoom-to-fit.
  - Match size (width/height/both), Crop & Mask presets (circle mask, 1:1, 16:9, 4:3, 4:5, reset), Sort selection (name, size, aspect ratio, color, import date), and one-click Auto-layout board (`src/boardPowerTools.ts`).
  - Opt-in Smart Autoplay toggle, additional embeds (Vimeo, Figma, Loom, Spotify, SoundCloud), and Download Originals.
- **Phase 5 (Delight):**
  - Custom tags and instant board search (`Ctrl+K` / `Cmd+K`), 100% offline auto-tagging (orientation, resolution, dominant color, transparency, format), and perceptual dHash visual similarity & duplicate detection (`src/boardDelight.ts`, `src/BoardPowerPanels.tsx`).
  - Dark board theme toggle persisted per board, fullscreen Present Mode stepping through frames/pages (`src/PresentMode.tsx`), Cloud URL imports for Dropbox/Google Drive/direct media & embeds (`src/CloudImportDialog.tsx`), and Grab-a-still for MP4s and GIFs.

**Verification & remaining gaps:**
- Verified: `npm run build` (`tsc && vite build && node server/package-site.mjs`) passed with zero errors.
- Pending hardware/runtime checks: `cargo check` / `tauri build` was not run locally because `rustc`/`cargo` is not installed on this Windows machine (covered by `.github/workflows/desktop.yml` or once Rust is installed). Live benchmarks for the 500-photo folder drop and 5,000-image <2s open target remain to be measured in the running app.


### Windows desktop & in-app verification · 2026-12-15 · desktop-shell

Verified on Windows with Rust `1.100.1`, Tauri 2 (`target\debug\board.exe` launched cleanly), and automated headless Chromium CDP tests against the running app (`10 / 10` passed, 0 console/runtime errors):

- **Rust disk store & 3-tier previews (`cargo test`):** `media_store::tests::generates_three_preview_tiers_on_disk` passed (writes content-addressed original + `sm` ≤ 96px, `md` ≤ 384px, `lg` ≤ 1280px JPEGs and verifies dimensions).
- **Windows release check (`cargo check --release`) & production web build (`npm run build`):** Both passed with zero errors (`1.74s` web, `1m 29s` Rust release check).
- **Phase 2 in-app & stress checks (Windows):**
  - 500-photo bulk import placed 500 placeholders with live progress banner without freezing (`57` RAF frames rendered during placement/hydration, max frame gap `167 ms`).
  - Active board reload completed in `12 ms`.
  - `/stress.html?sizes=5000&gpu=1` on Windows headless Chromium: Pan at 100% `60 fps`, Pan at 20% `60 fps`, Zoom 100%→fit→100% `23 fps`, Whole board slow drift `1.2 fps` (initial 5,000-JPEG decode running concurrently during phase 1; hardware WebView2 interactive timing remains worth measuring directly).
- **Phase 3 in-app checks:** Animated GIF arrived paused, decoded via WebCodecs `ImageDecoder` (fixed to await `decoder.completed` before reading `frameCount`), scrubbed (`1/2 → 2/2`), stepped frames, toggled loop (with auto-restart from frame 0 when clicking Play at end), grabbed a still onto canvas (`505 → 506` shapes), and toggled Play/Pause. Full-HD YouTube card (`HD` badge + inline click-to-play iframe), Vimeo, Figma, and rich link cards verified. Focus View opened fullscreen, stepped `5/506 → 6/506` with arrow keys, and closed on `Esc`.
- **Phase 4 in-app checks:** Minimap rendered all `506` shapes + live viewport and Zoom-to-Fit; Layers panel rendered and filtered links; Smart Autoplay toggled cleanly.
- **Phase 5 in-app checks:** Custom tag `#mood` added, Search (`"YouTube"`) returned match, perceptual dHash detected duplicate group (`Duplicate groups (1)`), Dark board toggled `.is-dark-board`, and Present Mode hid/restored chrome cleanly.


### Intel Mac verification & WebKit fixes · 2026-12-15 · desktop-shell

Checked on an Intel Mac (i7-8850H, macOS 15.8) in Chromium (Electron) and in **system WebKit** — the engine the Mac Tauri app uses — through a small native WKWebView harness with its own persistent data store. Rust: `cargo test --release` passes `media_store` (3 preview tiers on disk) and the new `link_meta` parser tests.

- **Phase 2, Chromium:** 500 JPEGs dropped at once → progress in 0.13 s, 500 placeholders in 0.36 s, all filled in 16 s, 47 fps average, longest frame 133 ms, 23 × 22 grid with no overlaps. 1,500 previews cached (3 per photo). GPU layer on at 5/15/30 % zoom, off at 100 %; zoom sweep 53 fps, longest frame 35 ms.
- **Phase 2, WebKit:** 500 placeholders in 0.54–0.79 s, all filled in 53–63 s with a cold preview cache (14 s when the same photos were imported before), 30–41 fps average, longest frame 250–373 ms, no overlaps. GPU layer switches the same way. A zoom sweep in the background harness window ran 20 fps — confirm in the foreground Tauri app.
- **Phase 3, both engines:** GIF/MP4 arrive paused; GIF step, scrub, loop, play and grab-a-still; MP4 play, pause, scrub, mute, loop and grab-a-still; Focus View via Space, arrows and Esc; YouTube card title/channel/HD thumbnail and inline playback.
- **Phase 4–5, WebKit:** match width/height, crop square/circle/reset, sort by name, auto-layout (10 overlaps → 0), download original(s), offline auto-tags, tag search, find similar, duplicate grouping, Loom/Spotify/SoundCloud/Vimeo/Figma embeds, cloud import of a direct image URL. dHash compares structure only, so recoloured copies group as duplicates.

Fixes made during the pass:

- **GIFs in the Mac app:** WebKit has no WebCodecs `ImageDecoder`, so GIF controls never appeared. `src/gifJsDecoder.ts` decodes GIFs in JavaScript (LZW, transparency, interlacing, disposal); it matched Chromium's decoder pixel-for-pixel on 680 frames of three real GIFs (500-frame GIF in 212 ms).
- **WebKit drops:** file entries from `webkitGetAsEntry()` can fail with "Path does not exist"; extraction now falls back to `getAsFile()` captured synchronously during the drop.
- **Large imports (partial):** the bulk importer selected every placeholder up front and applied each finished image as its own store change. Finished images now land in one batched change per frame and the selection happens at the end. In Chromium a 5,000-file import went from ~5 to ~10 files/s — still ~8 minutes, so not solved.
- **Rich link cards:** the desktop shell fetches pages in Rust (`fetch_link_metadata`, `ureq`, 8 s timeout, 768 KB cap) and reads Open Graph/Twitter/`<title>` metadata, so plain links get title, description, image and site name; cards grow to show the image. In the browser (CORS) cards are named after the page, or the site when the path is a locale, index or id.
- **YouTube thumbnails:** a missing `maxresdefault.jpg` comes back as a 120×90 grey image rather than an error; cards now fall back to `hqdefault.jpg`.
- **Toolbar stacking:** tldraw's layers are isolated beneath Board's toolbars, so on-canvas media controls no longer draw over the tool rail.
- **Undo:** Duplicate and Delete in the selection bar each create their own undo step.

Still open after this pass:

- **Interrupted imports:** a reload mid-import leaves the unfinished placeholders on the board with no resume (4,476 of 5,000 in the test).
- Foreground Tauri-app check of WebKit zoom speed; real Dropbox/Drive share links; the one unexplained `unhandledrejection` with an undefined reason seen in WebKit runs.


### Opening and importing big boards · 2026-12-15 · desktop-shell

Profiled with Chrome traces (headless Chrome 159 through CDP, plus the Onlook Electron frame on a Retina Intel Mac).

- **Slow opens were not about images.** 12.4 s of a 14 s main-thread block was tldraw encoding hatch-fill pattern tiles. tldraw 5.6 sizes pattern levels by *max zoom ÷ min zoom*; Board's 0.5 %–800 % range makes that 1,600, so every page load — even an empty board — allocated and PNG-encoded 16,384 px tiles (≈1 GB of canvas each) and attempted 32,768 px ones, twice (light and dark), and again after `onMount` changed the zoom steps. Only tiles up to the effective camera zoom are ever drawn. `vite.config.ts` now rewrites that one line in tldraw (dev pre-bundle and production build) to cap the ratio at 64, and Board passes its camera options at mount so the tiles are built once. The plugin warns if a tldraw upgrade changes the line.
- **Result, 5,000-image board, production build (headless, software rendering):** usable after 16.9–21.1 s with 16 s of blocking and a 12 s freeze → 1.2–2.7 s with ~1 s of blocking and no task over 0.9 s. Dev build in the Electron frame: last long task 6.3 s → 3.7 s (remaining time is React dev-mode rendering).
- **Slow imports were React re-rendering.** Throughput did not depend on board size (12 files/s onto 0 or 4,000 images), but each applied batch re-rendered tldraw's whole shape layer; 51 s of a 108 s, 1,500-photo import was React. Hydrated images are now applied every 250 ms instead of every frame: 1,500 photos 108 s → 35 s (14 → 43 files/s, steady) in the dev build.
- **Photos no longer live inside the board document.** Bulk imports inlined every original as a base64 data URL, so each save rewrote and each open re-read megabytes of text. They now go to tldraw's local asset store (an `asset:` Blob in IndexedDB), the same place single-file drops and backups already handle. A 2,000-photo board's document is 1.6 MB; backup still collects all 2,000 originals (8.4 MB, 0.5 s).
- **Deleted photos were never freed.** tldraw keeps an asset after its last shape is deleted so undo can restore it, and nothing ever removed it. A test board had piled up 11,200 orphaned originals. Board now drops assets no shape points at when a board opens (undo history doesn't survive a reload, so nothing can need them).
- **Previews decode each photo once** instead of once per size tier, and write all three tiers in one IndexedDB transaction; hydration runs 6 files at a time.
- **Measured in the Onlook frame (dev build, Retina Intel Mac):** 2,000 photos import at 13–14 files/s (~2.5 min) with the board responsive (≈45 fps); the per-file cost is now preview generation, not the board. Reopening that board is usable at 2.9 s.
- **Real camera photos were the true bottleneck.** With 12 MP JPEGs, making previews ran at 3 photos/s: each tier rescaled the full image, and canvas work on the page is effectively serial (6 at once only reached 3/s). Previews are now built in a pool of up to 4 workers (`previewWorker.ts`), each tier scaled from the one before it (full → 1280 → 384 → 96), with the main-thread path kept as a fallback. Full import of 100 × 12 MP photos in the frame: 4.3 → 8.4 files/s, and the board stays at 50 fps instead of dropping to 18. More files in flight (10 vs 6) gave no further gain. The desktop app still makes previews in Rust; this path covers the browser and the desktop fallback.
- **Desktop imports sent each photo as a JSON list of numbers.** For a typical 5 MB photo the page spent ~0.45 s on the main thread building a 19 MB JSON body (`Array.from` + stringify), and Rust ~0.35 s parsing it — about 0.85 s parse alone for a 12 MB photo (45 MB body). With 6 imports in flight that capped desktop imports near 2 photos/s and made the board stutter. `store_media_bytes` now takes the raw file as a binary IPC body with the MIME type in an `x-mime-type` header (JSON still accepted). Rust previews are also scaled in steps (full → 1280 → 384 → 96): a 12 MP store — hash, write, decode, three tiers — takes ~0.7 s on one core, and imports run 6 in parallel. Measured in a release `cargo test` (`timing_12mp_store`) and in the page; **not yet timed end to end in the real Mac app.**
- **Unfinished imports can be finished.** Closing or reloading mid-import, cancelling, or a file that fails leaves placeholders behind. The board now shows a bar ("37 files didn't finish importing") with **Choose files…** and **Remove placeholders**; dropping the same folder again also works. Files are matched to placeholders by name and size and filled in place, and files that already made it in are skipped rather than duplicated. Remove is one undo step. Tested headless: a 60-photo import interrupted by a reload, then finished by re-dropping all 60 (37 filled, 0 duplicates); and remove + undo.
- Follow-up: in the desktop app, bulk-imported originals are now kept twice — on disk by Rust and in tldraw's IndexedDB asset store. A Tauri asset store that resolves `asset:` to the disk copy would remove the second copy.

### Page 1 Action plan · Phase 3 · Board v1.0.0 · 2026-12-15

- All 16 wishlist Must rows checked. Prior phase results above cover the canvas, layout, bulk import, links and focus view.
- Intel Mac Chrome, isolated profile with generated fixtures: PNG clipboard event created an image and a URL created a Board card. H.264 MOV/MP4 and VP8 WebM opened paused at 0/3 seconds. Each hover rendered a 160 × 90 frame without seeking, a midpoint click reached 1.5 seconds and playback advanced. Right arrow stepped an eight-frame GIF to frame two.
- After deleting five items and reloading, a manual version recovered all five including three paused videos. The pre-restore version returned to the empty board. Restoring the oldest of 50 snapshots recovered its item and retained exactly 50 versions. Production build passed.
- Remaining checks: native Mac clipboard and system codec coverage, Phase 2 real desktop 400-photo timing and zoom, and Windows v1.0 verification when hardware is available. Clipboard events were simulated. History is local and separate from portable backup. Duplicate desktop original storage remains a follow-up.

### Board v1.0.1 · Media player, PureRef shortcuts, Smart Selection & smooth camera · 2026-12-15

- Consolidated `desktop-shell` (`v1.0.0`) into `main` as the single active GitHub branch.
- **GIF/MP4 player bar:** Moved Play/Pause into the scrubber bar (between frame-step controls for GIFs and at the left for videos), removed the floating bottom-right pause overlay when the bar is active, hid the bar until first play, and added gentle hover-only fade while playing. Verified live on Windows Chrome.
- **PureRef-style shortcuts:** Wired `Ctrl/⌘ + ←/→/↑/↓` to non-overlapping directional push-alignment (`pushAlignSelection`), `Ctrl/⌘ + Alt + Arrow` to width/height normalization, `Ctrl/⌘ + Shift + Arrow` to stacking, and `Ctrl/⌘ + P` to grid tidy / auto-layout. Verified live on Windows Chrome.
- **FigJam-style Smart Selection (`BoardGutterSpacing.tsx`):** Added draggable pink horizontal and vertical gutter spacing handles (with `Shift` 8 px snapping) and pink center dots (`◉`) for drag-to-swap/reorder with reflow across 1D rows/columns, 2D uniform grids, and multi-column/multi-row masonry layouts. Verified live on Windows Chrome with mixed vertical/horizontal 4-column masonry boards.
- **Smooth `Ctrl/⌘ + 0` & camera flights (`boardCamera.ts`):** Added Photoshop-style `Ctrl/⌘ + 0` zoom-to-selection / fit-board with logarithmic zoom interpolation, isolated `<ZoomReadout />` from toolbar re-renders, decoupled gutter layout calculation from camera ticks, and switched media overlays to GPU `translate3d` with viewport culling. Verified live on Windows Chrome and `npm run build` passed.

### Board v1.0.2 · Quiet Swiss Gallery design system & typography · 2026-12-15

- Created [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) and linked it in `AGENTS.md` and `DECISIONS.md` as the canonical visual reference.
- Implemented `src/designSystem.css` across all Board surfaces: full-bleed canvas with unified `40px` floating header/selection/camera capsules (`32px` inner buttons), slim `44px` left monochrome icon rail with instant hover tooltips, harmonized Home gallery, Minimap, Rich Link/YouTube cards, Layers/Search/Similar drawer, Focus View, Present Mode, import bars, dialogs, tldraw popovers, and Dark Board portal parity (`html.is-dark-board`).
- Bundled `@fontsource-variable/dm-sans/standard.css` (`wght` + `opsz` axes, Regular `400` and Bold `700`) offline and updated `server/package-site.mjs` to package `.woff2`/`.woff` assets. Removed `backdrop-filter` and `-webkit-font-smoothing` from text-bearing chrome to preserve Windows ClearType subpixel rendering at `13px`.
- Verified `npm run build` (`tsc && vite build && node server/package-site.mjs`) passed cleanly.

### Board v1.0.3 · Code review fixes · 2026-12-15

- Reviewed the whole codebase (core state and sync, import/media, canvas UI, Tauri backend and Site worker, CSS). Fixed the five highest-severity findings; the rest are listed below as follow-ups.
- **Site packaging (`server/package-site.mjs`):** asset keys use forward slashes on every OS (on Windows they were `\assets/...`, so the Site served no JS, CSS or fonts), and the build fails on unknown file types. Verified the keys in `dist/server/index.js`.
- **Miro import (`miroImport.ts`):** HTML is parsed with `DOMParser` and scripts/styles are removed. Verified in Chrome that `<img onerror>` and `<script>` content did not run and the text was still extracted.
- **Link cards (`BoardLinkCardShape.tsx`, `FocusView.tsx`):** `safeEmbedUrl`/`safeLinkUrl` allow only `https` embeds on the six player hosts and `http(s)` links, and iframes are sandboxed. Verified `javascript:`, `data:`, unknown-host and `http` embeds are rejected.
- **Desktop CSP (`tauri.conf.json`):** replaced `csp: null` with a strict policy. Verified the production build under the same header in Chrome: Home and the board editor render with no app violations, while inline scripts, string `eval` and unknown iframe hosts are blocked. Not yet verified inside the Tauri window (no Rust toolchain on the test machine).
- **Cloud conflicts (`App.tsx`):** "Use latest cloud versions" keeps the local board as "(local copy)" with a new cloud id and adds the cloud version beside it. Verified end to end in Chrome against the real Site worker with an in-memory bucket: conflict, resolve, and both boards synced.
- `npx tsc --noEmit` and `npm run build` passed.

**Open review follow-ups (not yet fixed):** media play/pause recorded in undo history; a malformed GIF code size can hang the JS decoder; animated-image decode memory and bitmap leaks; data-URL assets from Miro/cloud import and still grabs; cloud pulls fork boards and orphan local versions; link-preview redirects to local addresses and non-atomic media writes in Rust; Focus View arrow keys also nudge the selection; minimap drag drift; side panel covering the minimap; no `prefers-reduced-motion`; weak focus rings; leftover `whiteboard.css` overrides.

### Board v1.1.0 · Design pass · 2026-12-15

- Ran a UI sweep of every surface (Home, canvas, selection, panels, dialogs, dark mode, Focus View, Present mode, narrow widths) in Chrome with a populated board, and fixed the four biggest issues.
- **Floating selection bar (`BoardCanvasControls.tsx`):** Board's selection bar floats 12 px above the selection, centred, flips below under the header, clamps between header and bottom controls, follows the camera without React re-renders, and hides while dragging, resizing or editing. tldraw's `ImageToolbar`/`VideoToolbar` are disabled. Verified in Chrome: centred within 2 px on single and multi-selections, flips below the title at the top, moves with a camera pan, hidden during a drag and back after, correct in Dark Board.
- **Canvas typography (`BoardGuides.ts`):** tldraw's `sans` font maps to bundled DM Sans Variable and is the default for new shapes. Verified new notes and text use `sans` and render in DM Sans.
- **Home thumbnails (`boardThumbnails.ts`, `App.tsx`):** schematic 640×320 renders of the largest 200 items from cached previews, stored in IndexedDB `board.thumbnails.v1`, captured after opening, 2 s after edits settle and when leaving a board, shown letterboxed on the board's own background. Verified a populated board shows its thumbnail on Home.
- **Narrow Home (`designSystem.css`):** the two-column grid now collapses below 900 px. Verified Home fills the width at 900 and 600 px.
- `npx tsc --noEmit` and `npm run build` passed.

**Design follow-ups (not yet done):** relative "Edited" times and a "⋯" card menu; one privacy badge instead of three; move "Import from Miro" and the version label out of the canvas header; empty-board hint; side-panel tab wrapping, hover-only lock icons and layer thumbnails; Miro dialog pre-filled URL and "never in chat" placeholders; link dialog text-box padding; Backup as a menu item; hide Restore on the current version; focus rings and reduced motion.

### Board v1.2.0 · Groups as glue · 2026-12-15

- **Decision:** groups are invisible glue (move and scale together; no name, background or visible frame). Named, visible containers are frames. Recorded in `DECISIONS.md`.
- **Selection bar (`BoardCanvasControls.tsx`):** a single selected group reads "Group · N items" with an Ungroup button; several items get a Group button; inside a group the label reads "N selected · in group".
- **Arrange targets (`boardPowerTools.ts` `getArrangeShapes`):** when exactly one group is selected, Tidy (Y / Ctrl+P), Grid settings, Match size, Sort, Align, Distribute, Stack, Crop, Download and the Smart Selection gutter handles act on its direct children. Groups mixed with other items stay one unit.
- **Visuals (`boardGroups.tsx`, `designSystem.css`):** tldraw's group is a core shape that cannot be replaced, so Board patches two prototype methods: solid hover/selection outline instead of dashes, and a faint solid hairline while working inside a group.
- **Swap dot click (`BoardGutterSpacing.tsx`):** a press on a reorder dot without movement selects that item. Without this, the centre of each grouped item was unclickable.
- Verified on Windows in headless Chrome 159 over CDP against the dev server (`22 / 22` checks, 0 runtime errors): Group button; "Group · 4 items" label; Ungroup button; 4 gutter handles on group contents; hovering a child hints the group; Y tidied the contents into a 2 × 2 grid with 24 px gaps while the group stayed selected with 4 children; one undo restored all positions; Arrange menu enabled for a lone group (only Group disabled); Ctrl+← push-aligned contents; double-click entered the group with the new label and hairline; Esc left it and hid the hairline; Ctrl+Shift+G, Ctrl+G and the Ungroup button; a group plus a loose item counts as 2. Screenshots checked for the selected, hover and inside states.
- `npx tsc --noEmit` and `npm run build:app` passed. Not yet checked: real images (tested with shapes), WebKit/Mac, Dark Board, and a manual pass with a real mouse.

**Next:** frames (done in v1.3.0).

### Board v1.3.0 · Frames as sections · Present mode removed · 2026-12-15

- **Decision:** frames are Board's visible, named sections; groups stay invisible glue. Present mode was removed at Rafael's request (`src/PresentMode.tsx`, its header button, state and CSS). Recorded in `DECISIONS.md`.
- **Review first (Chrome, populated board):** stock tldraw frames; the selection bar read "1 selected", greyed out every Arrange item and covered the frame title; titles shrank to illegible below ~29% zoom (tldraw caps the heading scale at 3.5×); tldraw's label-chip look. From the code: the GPU image layer is ineligible whenever an image sits inside or above a frame (not yet measured).
- **`BoardFrameShape.tsx`:** `BoardFrameShapeUtil` extends tldraw's frame (not a core shape, so it can be registered) and scales the heading by the factor beyond tldraw's cap so titles keep their screen size, truncated at the frame's screen width. `registerFrameAutoGrow` grows a lone selected frame right/down when its children overflow after an arrange, mirroring the left/top margin; it never shrinks or moves the frame, and does nothing when contents fit (so undo doesn't resize it).
- **Selection bar (`BoardCanvasControls.tsx`):** "Frame · N items" / "Frame · empty"; Rename (enters title editing), Fit to contents (tldraw `fitFrameToContent`, disabled when empty), Remove frame keeping contents (tldraw `removeFrame`). The bar clears the 30 px title above an unrotated frame. `getArrangeShapes` now treats a lone frame like a lone group.
- **Style (`designSystem.css`):** white frame body (`--ds-surface`, dark `--ds-dark-surface`), `--ds-border-strong` hairline, plain 12 px/600 DM Sans title in `--ds-ink-secondary` with no chip.
- Verified on Windows in headless Chrome 159 over CDP against the dev server (`19 / 19` frame checks, 0 runtime errors): Present button gone; frame label and three buttons; bar 18 px above the title; spacing handles on frame contents; Y tidied contents with the frame kept selected and unchanged in size when they fit; one undo restored everything; Match both + Y overflowed and the frame grew 520 → 554 px wide with no clipping; two undos restored 520 × 520; Arrange menu enabled (only Group/Ungroup disabled); Rename saved a typed name; Fit to contents left 50 px on both sides; empty-frame label and disabled Fit; title 16 px tall at both 50% and 10% zoom and within the frame's screen width; Remove frame left all four images on the page. Screenshots checked in light, dark and zoomed out. The v1.2.0 group suite still passes `22 / 22`.
- `npx tsc --noEmit` and `npm run build` passed. Not yet checked: WebKit/Mac, rotated frames, nested frames, Miro-imported frames, real mouse use.

**Follow-ups:** measure the GPU-layer cost of frames on a 500+ image board and decide whether the fast path should support them; titles of narrow frames truncate heavily when zoomed far out.

### Board v1.4.0 · Style menu · 2026-12-15

- **Finding:** `StylePanel: null` (since the UI redesign, `35a21cb`) left Board with no way to change colour, fill, outline, size, font or opacity; the roadmap's "stroke-width slider" was no longer in the code.
- **`BoardStyleMenu.tsx`:** a Style dropdown in the selection bar driven by `editor.getSharedStyles()`/`getSharedOpacity()`, so it only shows sections the selection supports, marks shared values and leaves mixed values unmarked. Each pick calls `setStyleForSelectedShapes` + `setStyleForNextShapes` (or the opacity equivalents) behind one history mark. Palette: nine of tldraw's colours, swatches from the current theme; an off-palette selected colour is appended. Text alignment drives both `textAlign` (text) and `align` (labels).
- **Frames (`BoardFrameShape.tsx`):** background `white | none | tint` and title `label | heading` live in `meta.boardFrameFill` / `meta.boardFrameTitle`; picking a colour sets `props.color` and switches the frame to tint (unless its background is none). Tint mixes the colour's `semi` shade 55% into the surface. Heading titles are 1.75×, with the click target scaled to match in `getGeometry`; the selection bar clears the larger title.
- **Style:** compact one-line rows (label left, segmented options right) so a connector's nine sections fit without scrolling at 900 px height; tokens make it follow Dark Board.
- Verified on Windows in headless Chrome 159 over CDP (`27 / 27` style checks, 0 runtime errors): correct sections for a shape, sticky, text, connector, line, image (opacity only) and frame; colour/fill/dash/size/geo, sticky colour/font/align, text align/font, connector heads/route, line spline and opacity applied; menu stays open with active options marked; choices carried to `stylesForNextShape`; one undo per step; frame tint renders a coloured fill, none renders transparent; large title 28 px tall vs 16, bar 22 px clear of it, and clicking the end of the large title selects the frame; a mixed shape+frame selection and a group both take a colour. Screenshots checked light and dark. Frame suite `19 / 19` and group suite `22 / 22` still pass.
- `npx tsc --noEmit` and `npm run build` passed. Not yet checked: WebKit/Mac, real mouse use, vertical alignment and the less common geo shapes (not exposed).

### Board v1.5.0 · Piles · 2026-12-15

- **`boardPiles.tsx`:** `pileGroup` stores each child's `x`, `y`, `rotation` and `index` (group space) in `meta.boardPile`, then animates the children (`animateShapes`, 320 ms ease-out) into a stack around the group's centre. The tilt (up to ~7°, top item ≤ ~1°) and offset (up to 8% of the smallest item, max 24 px) come from a hash of each id, so a pile always looks the same. Children are re-layered largest-first using their existing index keys. `spreadGroup` restores the stored spots, offset by how far the top item moved inside the group, and clears the marker (`boardPile: null`, because tldraw merges `meta`). `pileSelection` groups loose items and piles them behind one history mark.
- **UI:** selection bar label "Pile · N items" with Spread pile; Pile up for a lone group or several loose items. `getArrangeShapes` treats a lone pile as one unit, so Arrange and the spacing handles leave it alone. `BoardPileBadges` draws a count pill on each visible pile's top-right corner, kept below the header and inside the canvas; clicking it spreads the pile.
- Verified on Windows in headless Chrome 159 over CDP (`18 / 18` pile checks, 0 runtime errors): Pile up on six loose images made one group, labelled, stacked within 12 px of a centre, tilted ≤ 0.12 rad, largest at the bottom, with Spread shown, no spacing handles and a "6" badge; one undo restored the loose, ungrouped layout; an existing group piled, moved by (900, 120), and spread to the original layout offset by exactly that amount with rotations and stacking order restored; undo re-piled it; Y left a pile intact; the pile survived a reload and its badge spread it. Screenshots checked light and dark. Style `27 / 27`, frames `19 / 19` and groups `22 / 22` still pass.
- `npx tsc --noEmit` and `npm run build` passed. Known limits: Ungroup on a pile (Ctrl+Shift+G) leaves its items stacked as loose shapes; items added to a pile later stay where they are on Spread. Not yet checked: WebKit/Mac, real mouse use, piles inside frames.

### Board v1.5.1 · P shortcut for piles · 2026-12-15

- **`BoardCanvasControls.tsx`:** plain **P** (no modifiers, select tool idle, not editing text) spreads a selected pile, or piles a selected group or several items; it does nothing for a single plain shape. Tooltips show "(P)". Ctrl/⌘+P (tidy / auto-layout) is unchanged.
- Verified in headless Chrome 159 over CDP (`7 / 7`, 0 runtime errors): P ignored on one plain shape; P piled four items; the Spread tooltip reads "Spread pile (P)"; P spread the pile; P re-piled the group; one undo reverted it; typing "p" while editing a sticky note didn't pile. The pile suite still passes `18 / 18`. `npx tsc --noEmit` and `npm run build` passed.

### Board v1.5.2 · G shortcut for groups · 2026-12-15

- **`BoardCanvasControls.tsx`:** plain **G** (select tool idle, not editing text) groups several selected items or ungroups a selected group or pile, as one undo step. With nothing selected or a single ordinary shape, the key falls through to tldraw's G (Shape tool), so that behaviour is unchanged. Group/Ungroup tooltips and Arrange menu hints now show G; Ctrl/⌘+G and Ctrl/⌘+Shift+G still work.
- Verified in headless Chrome 159 over CDP (`11 / 11`, 0 runtime errors): G with nothing or one shape selected opened the Shape tool; G grouped three items; the Ungroup tooltip reads "Ungroup (G)"; G ungrouped with the items still selected; undo steps; Ctrl+G and Ctrl+Shift+G; G ungrouped a pile; typing "g" in a sticky note was text. Group `22 / 22` and pile `18 / 18` suites still pass. `npx tsc --noEmit` and `npm run build` passed.

### Board v1.6.0 · Home polish · 2026-12-15

- Closes three of the v1.1.0 design follow-ups: relative "Edited" times, a "⋯" card menu, and one privacy indicator instead of three.
- **`BoardHome.tsx` (new):** relative edit times (`Intl.RelativeTimeFormat`, refreshed each minute, exact time as tooltip), sort and search (`sortBoards`, sort kept in `localStorage` `board.home-sort.v1`), the search/sort bar, and the card menu.
- **`App.tsx`:** removed the Local-first badge and sidebar privacy card; card actions moved into the menu; **Duplicate** collects the stored board like a backup and restores it as a new board ("Name copy"); **Download backup** now works for any board from Home (no live editor needed; the canvas dialog still uses the live editor); dashed **New board** card at the end of the grid; search and sort appear from 6 boards; "N of M boards" while searching and a no-match message.
- Verified in headless Chrome 159 over CDP against the dev server (`30 / 30` checks plus a canvas backup check, 0 runtime errors): one privacy indicator; "Edited just now" with tooltip; menu items; Duplicate copies content and stays independent of the original; Download backup from Home; Rename and Remove from the menu; tools hidden below 6 boards and shown at 6; hours/days/date/date-with-year labels; sort by last edited, name (case-insensitive, 9 before 10) and date created; sort persists across reload; search, count, no-match message, Escape clears; the New board card creates and opens a board; no horizontal overflow at 560 px. The canvas "Download backup" still works.
- `npx tsc --noEmit` and `npm run build` passed. Not yet checked: WebKit/Mac, the desktop app's download path for Home backups, and Duplicate on a large media-heavy board (it copies every media file, so it takes as long as a backup).
- Still open from v1.1.0: move "Import from Miro" and the version label out of the canvas header; empty-board hint.

### Board v1.6.1 · Layers panel clean-up · 2026-12-15

- Prompted by a Windows screenshot (100% scaling, 1920×1200) where the panel looked odd. The screenshot had been resampled, so text sharpness couldn't be judged from it; a 1× render in Chrome showed DM Sans rendering normally. The visible problems were layout and labels, fixed here. Closes the v1.1.0 follow-ups "side-panel tab wrapping" and "hover-only lock icons".
- **`boardDelight.ts`:** `getShapeKindName` gives readable fallback names (Image, Drawing, Rectangle/Ellipse/…, Arrow, Sticky note, …). Placeholder file names such as tldraw's "tldrawFile" are ignored.
- **`BoardPowerPanels.tsx`:** per-kind icons; "Search & Tags" tab is "Search" (tooltip keeps "Search & tags"); filters only for kinds on the page.
- **`designSystem.css`:** tabs 13 px / 500, selected 600 (was 400 → 700), no wrapping; chips 12 px on one scrolling row with an edge fade from five chips; layer rows 13 px; lock buttons hidden until hover, selection, focus or locked.
- Verified in headless Chrome 159 over CDP (`10 / 10`, 0 runtime errors): readable names for a pasted image, a named image, a drawing, a rectangle, an ellipse and an arrow; tabs 30 px tall; header doesn't overflow; filters `All (6)` and `Images` only; four kinds, four icons; chips on one row; selected tab weight 600; lock hidden on idle rows, shown when locked and on hover; search finds "Drawing". `npx tsc --noEmit` and `npm run build` passed.
- Not yet checked: on your real Windows display, whether text still looks soft. If it does, an unscaled screenshot (Win+Shift+S, pasted as a file) would show it.

### Board v1.7.0 · Dotted canvas and Canvas menu · 2026-12-15

- **Before:** the only background pattern was tldraw's grid, which appears only in grid mode. Grid mode also snaps every move, so the dots and snapping couldn't be separated.
- **`BoardCanvasGrid.tsx` (new):** `BoardGridPattern` draws the pattern as an SVG in tldraw's background layer, under shapes and under the GPU image layer. It follows the camera through a `react` effect, without React re-renders. When zoomed out, the spacing doubles to stay at least 14 px on screen, and the finer level cross-fades. `CanvasMenu` offers background (Paper/White/Warm/Cool/Dark), pattern (Dots/Lines/None), spacing (10/20/40) and snap (To grid/Off).
- **`App.tsx`:** tldraw's `Grid` component is off. Board settings drive the pattern atom, the document `gridSize` and `isGridMode`, and these updates are kept out of undo history. The moon button is replaced by the Canvas menu. New setting: `settings.gridStyle` (missing means dots).
- Verified in headless Chrome 159 over CDP (`20 / 20`, 0 runtime errors):
  - Dots are on by default, and tldraw's grid is gone.
  - Spacing is 20 px at 100%, and a dot sits exactly on page (0, 0) with an offset camera.
  - The pattern sits in the background layer.
  - At 50% the dots are 20 px apart, with a faint 10 px level at opacity 0.43. At 10% they are 16 px apart.
  - The menu rows are present, current choices are marked, and the menu stays open after a pick.
  - Lines and None work. Large gives 40 px dots and 40 px snapping. Snap Off keeps the dots.
  - White, Dark, and Warm (which leaves Dark) work.
  - Undo leaves canvas settings alone, and settings persist across reload.
  - With Snap on, a dragged shape landed on (340, 80).
- **Regression suites, updated for the removed moon button:** Style `27 / 27`, Frames `19 / 19`, Piles `18 / 18`. `npx tsc --noEmit` and `npm run build` passed.
- **Not yet checked:** WebKit/Mac, the GPU image layer path (500+ images) with the pattern, and frame-rate cost while panning on a large board.

### Board v1.7.1 · Gentler dot grid · 2026-12-15

- Feedback: the dots were too thick, especially zoomed out. The dot radius is now 0.75 px (was 1), the dots `rgb(0 0 0 / 16%)` (was 22%), dark-mode dots 12% (was 17%), and lines 5% (was 7%). The minimum on-screen spacing is now 18 px (was 14).
- Verified with the grid suite (`20 / 20`, 0 runtime errors; zoom thresholds updated: 50% → 20 px dots plus a faint 10 px level under 0.2 opacity; 10% → spacing between 18 and 36 px). `npx tsc --noEmit` and `npm run build` passed.

### Board v1.7.2 · Moon button back, snapping off for new boards · 2026-12-15

- The moon/sun button is back next to the Canvas menu. Both control the same per-board `darkMode`.
- New boards (`createBoardMeta`, a fresh install's first board) and boards with no saved settings now default to `gridEnabled: false`. Stored boards keep their value. Backups and duplicates carry the original's setting.
- Verified: grid suite `24 / 24` (adds: a new board has grid mode off and stores `gridEnabled: false`; the moon turns dark on, the sun turns it off; the moon follows a menu pick). Regression suites with snapping off by default: Frames `19 / 19`, Piles `18 / 18`, Style `27 / 27`, Groups `22 / 22`, G `11 / 11`, P `7 / 7`, all with 0 runtime errors. `npx tsc --noEmit` and `npm run build` passed.

### Board v1.7.3 · Backgrounds per mode · 2026-12-15

- Feedback: the Background row mixed four light colours with a single Dark swatch. Now a Mode row (Light/Dark) sits above a Background row whose four swatches come from the current mode. New setting `settings.darkBackground` (default Charcoal `#0f0f10`); `background` stays the light colour. `getBoardBackground(settings, dark)` picks the colour for the canvas. Thumbnails read the canvas `--board-background` instead of fixed colours. Dark swatches get a light hairline on the dark menu.
- Verified: grid suite `29 / 29` (light palette Paper/White/Warm/Cool; Mode Dark turns on dark board with Charcoal/Graphite/Warm/Cool and Charcoal marked; Graphite applies; moon shows Sun; Light restores White; moon back to dark restores Graphite; Warm light; persistence and undo as before). Frames `19 / 19`, Piles `18 / 18`, Style `27 / 27`, Home `30 / 30`, 0 runtime errors. `npx tsc --noEmit` and `npm run build` passed.

### Board v1.7.4 · Frame selection · 2026-12-16

- `frameSelection` (`src/boardFrameSelection.ts`) wraps a selection that shares one parent (page or frame) in a new frame with 40 px padding, placed at the lowest selected item's stacking position. Entry points: selection bar button, Shift+F, Arrange menu, and the right-click menu (`BoardContextMenu.tsx` extends tldraw's default).
- Making room: siblings touching the frame plus 40 px clearance (the top clearance also covers the title's screen height) move the shortest way out; a moved item pushes whatever it lands on in the same direction (24 px gap). Items that already overlapped each other are left alone, so piles stay piles.
- Selections filling under 40% of their bounding box are packed into a compact grid (reading order, roughly square, 24 px gap) at the selection's top-left before framing.
- Packed items and pushed neighbours ease into place (320 ms, ease-out cubic, like piles; instant with reduced motion). The frame is selected and its title opened only after they land, because `registerFrameAutoGrow` would otherwise stretch the selected frame around items still in flight.
- Dev view options for side-by-side previews: `?home`, `?home=empty`, `?board=<id>`, `?dark=1|0` and `?open=<state>` (`search | layers | minimap | focus | arrange | canvas | link | miro | versions | backup | importing | frame`). None of them write to storage, except `?open=frame` on a board without frames, which adds one sample frame of existing images (no media copied).
- Verified on a 74-image board: six scattered images packed into a 3×2 frame (968×472); 0 neighbours on the frame or inside the clearance, 0 overlapping siblings; undo restores the board. Title focus after framing confirmed. `npx tsc --noEmit` and `npm run build` passed. Not yet confirmed with real input: the right-click item and Shift+F after the menu and naming changes (synthetic events could not open tldraw's context menu or reach the app's key handlers in the test harness).

### Board v1.8.0 · Item naming, frame-accurate video player, video cropping, Layers drag & media clipboard · 2026-12-16

- **Item & batch naming (`src/boardNaming.ts`, `src/BoardNameOverlay.tsx`, `src/BoardCanvasGrid.tsx`):** `Tab` / `F2` / selection bar rename button opens a floating popover above the selection to name single items or sequentially suffix rows/grids in spatial reading order (`_01`, `-001`, `1`, `A`, configurable start number). Custom names persist in `meta.boardName`, carry into downloads (`<name>.<ext>`), Search, Layers, Sort, and Focus View, and fall back to original filenames for unnamed media. On-canvas pills render at 20% pill opacity with 100% text, edit inline on single click, and toggle via **Canvas → Names** (`Hover` / `Always` / `Off`) or **`Shift+N`** (`Always` ↔ `Off`). **`Shift+L`** toggles top-right `VIDEO`/`GIF` badges (`Canvas → Labels`).
- **Single frame-by-frame video player & persistent pauses (`src/BoardMediaOverlay.tsx`, `src/BoardImageShape.tsx`, `src/boardMediaState.ts`, `src/FocusView.tsx`):** Removed `src/VideoScrubPreview.tsx` and disabled Chrome's native `<video controls>` via `BoardVideoShapeUtil`. Added coalesced one-in-flight `seeked` scrubbing, `requestVideoFrameCallback` sync + FPS detection, `<` / `>` and `←` / `→` frame stepping, fixed-width monospace timecode, centered pill sizing, pause-leave hide, suppressed center Play button on bar hover and multi-selection (clearing Figma-style swap handles), bottom-flipped selection bar clearance, persistent paused video timestamps (`props.time`) and GIF frames (`meta.boardGifFrame`) with synchronous `localStorage` fallback, and **Autoplay visible** (all visible media muted, up to 24, solid filled active button, clean pause-all on off).
- **Video cropping & smart still capture (`src/BoardVideoCropOverlay.tsx`, `src/BoardImageShape.tsx`, `src/boardPowerTools.ts`):** Enabled **Crop** menu presets (`1:1`, `16:9`, `4:3`, `4:5`, `Circle`, `Reset`) and double-click / **Freeform crop** 8-handle interactive cropping + inner panning for videos (`meta.boardCrop`). Captured stills name themselves `<source>_F#`, honor video crop/circle mask, drop into the first open side (**Right → Bottom → Left → Top**), and play a GPU-composited 110% → 100% camera-shutter white flash (`z-index: 600`).
- **Layers drag-to-reorder & Delete shortcut (`src/BoardPowerPanels.tsx`, `src/BoardCanvasControls.tsx`):** Added zero-wiggle pointer drag-to-reorder with live neighbor displacement, slot hysteresis, auto-scroll, **Front / Up / Down / Back** controls, and FLIP animations. Made `Delete` / `Backspace` work reliably across canvas, Layers panel, and range sliders.
- **Enhanced `Ctrl+C` / `Ctrl+V` clipboard (`src/boardClipboard.ts`, `src-tauri/src/clipboard_files.rs`):** Browser `Ctrl+C` on an image, GIF, or video writes both `<div data-tldraw>` and `image/png` (or current paused frame); Board's capture-phase `paste` handler prioritizes `<div data-tldraw>` for lossless Board → Board pastes. Tauri desktop command `copy_files_to_clipboard` stages renamed original files and writes native Windows `CF_HDROP` (+ `HTML Format`) and macOS `NSPasteboard` file URLs.
- **Verification:** `npm run build` (`tsc && vite build && node server/package-site.mjs`) passed with 0 errors; interactive canvas behaviors manually tested live on Windows Chrome during development. **Pending CI/platform check:** local Windows machine lacks Visual Studio C++ Build Tools (`link.exe`), so `src-tauri/src/clipboard_files.rs` will be compiled and verified by the GitHub Actions `desktop.yml` Windows & macOS matrix on push/tag. Private Site deployment remains separate if not triggered automatically.

### Design Explo_04 · Canvas design integration in progress

- In the live Onlook board, verified the bottom dock, jumping to a top-level frame, Pick and Reject flags, the Picks filter, and adjacent Layers selections joining into a solid ink block.
- Verified that the selection bar opens and closes video review, that In and Out set the playback range, and that Clear removes it. On an existing clip, also checked loop playback, shuttle and the frame-note lifecycle through the review handler. Restored the clip after testing. The production web build passed.
- Remaining checks include physical keyboard input, dark and narrow layout, and native desktop behavior. Frame drawing and synchronized take comparison remain design studies.

### Board v1.9.0 · Design Explo_04

- The production app's Boards screen uses a compact header and a full-width gallery with three desktop columns, unframed previews, and a solid New board tile. Verified the heading, preview grid, board menus and backup entry point in the live Windows preview.
- The versioned production build passed. Native desktop verification, on-frame drawing and synchronized take comparison remain open.
- Published the v1.9.0 source release on GitHub and verified the owner-only Board Site deployment from the same release tree. The Site retained its existing access policy.

### Board v1.10.0 · Design Explo_04 screen review

Compared the 25 Explo_04 reference frames against the pre-redesign v1.8.0 source and the live app. The studies cover canvas states and tools as well as full app screens.

| Reference | Live app |
| --- | --- |
| Board overview | Bottom dock, numbered frame viewpoints, and a neutral file-drop cue. |
| Outline & viewpoints | Outline lists top-level sections in spatial order, with child counts and numbered shortcuts. |
| Frames & groups | Groups and piles reuse the existing model. Frames can opt into automatic layout with the current Tidy columns and gap. |
| Selecting | Freeform lasso and a same-type action join the existing selection and grouping controls. The lasso matches item centres. |
| Drawing | Pen, Marker, and Highlighter share a contextual colour strip. Shift draws a straight segment, and the selection bar can attach strokes to an image by grouping them. |
| Arrows | Selected connectors expose straight, elbow and curved routes and a label action. Style retains endpoints, stroke and colour. |
| Rename | Pattern tokens and find-and-replace share the existing naming flow, with ordering and before-and-after rows. |
| Cull | The selection opens a media review stage with a filmstrip, flags, stars and keyboard navigation. |
| Flags on board | Picks, rejects and unflagged items use the existing board filter and marks. |
| Compare | Images support side by side, wipe, overlay and difference. Keep A or B flags a winner and advances through the remaining selection. |
| Video review | The on-canvas transport opens a notes rail. Notes and drawings are pinned to the paused time and can be resolved. |
| Compare takes | A pair of videos shares transport and frame stepping, with a configurable offset, frame rate and comparison layout. |
| Image tools | Images expose flip, 90° rotation, actual-size zoom, greyscale preview and colour picking where supported. Crop and opacity retain their existing controls. |
| Arrange | Alignment, spacing, stacking, sorting, sizing and grouping remain in the existing selection menu. |
| Tidy | Grid settings and live canvas spacing retain their existing controls. |
| Layers | Contiguous selections form one ink block. Reordering, locking, Search and Similar retain their existing controls. |
| Style | Shared monochrome options continue to reflect the selected shape type. |
| Frames & menu | The frame actions and context menu remain available, alongside Auto grid. |
| Crop | Freeform crop, aspect presets, masks and reset remain available. |
| Video on canvas | The existing paused-frame transport remains available outside review. |
| Boards | Full-width preview gallery, compact app bar, board menus and backup restore. |
| New board & pages | Existing creation and page management remain available through the gallery and canvas header. |
| History | A named history drawer with ink-selected rows, compare counts and an explicit restore action. |
| Dark & canvas | The same controls use inverse ink and the saved canvas background, grid and snap settings. |
| System | Shared monochrome chrome, contextual controls and spatial magenta across the app. |

Verified in the live Windows web preview: outline navigation controls, auto-grid reflow on child addition, lasso selection, image wipe, cull flag and advance, two-take play/pause and offset, drawing-note persistence in the shape record, rename token preview, history comparison, drawing tool activation, and the Pages, Arrange, Crop, Style, Canvas and Image entry points. The dark ink tokens were checked on the live canvas. Existing media used for review was restored after testing.

The history comparison reports record changes. Ghosted historical content and per-version thumbnails remain in the study. Canvas sections stay as frames on the board. Native desktop and physical touch verification remain open.

The production build passed. The tagged source release is on GitHub, and the matching Site deployment succeeded with the existing owner-only access policy.

### Explo_04 · Arrange visual pass

Rechecked the annotated Arrange reference against Live App Review. The development preview now uses one board-and-page capsule with a board thumbnail, six controls on the right, and a ten-button dock with secondary drawing and import tools in context. Arrange uses the reference's 272 px panel, eight alignment and distribution icons, and nested Match size, Sort by and Stack menus. Verified those controls and widths in the live desktop frame. The production build passed.

### Board v1.11.0 · Explo_04 visual alignment

- Applied the study's Paper and dark backgrounds, Shadows, Layers tab treatment, Style width, and Rename panel width. Pages show item counts and empty canvases show the direct media, link, folder and Miro entry points.
- Tidy previews placements on the board in a side panel. Video crop uses white crop corners, a thirds overlay, a dimensions readout and aspect buttons.
- Video review opens the dark stage with separate transport, filmstrip and notes. Cull and Compare use dark full-screen stages. Take comparison has two real filmstrips. History opens the selected saved canvas read only with an ink-selected drawer and a comparison overlay.
- In the live Windows web preview, verified the video workspace fills the viewport, generates twelve filmstrip frames, steps the supplied clip and opens drawing and range controls. Verified that history previews real saved shapes and returns a comparison, Tidy renders the prospective placements and switches layouts, and the video crop overlay presents eight handles and six actions. Native window, phone and physical-input checks remain open.
- Verified both take filmstrips and the four import actions on an empty page in the live app. The temporary empty page was removed after the check. The production build passed, the GitHub release was published, and the matching owner-only Site deployment succeeded with its access policy preserved.

### Design Explo_04 · Development branch verification

- Checked the 25 design references in Onlook and verified DM Sans in the live gallery and canvas. The live Arrange menu is 272 px wide with eight alignment and distribution controls. The 340 px Tidy panel previewed six placements before applying any edits. Rename stayed within the viewport when opened for eight items.
- In the live review workspaces, verified image wipe, Cull grid navigation, two populated take filmstrips, one-frame video stepping, the notes rail, and read-only display of a saved version. Opened the dark Canvas menu at a 430 px viewport and checked for horizontal overflow.
- Video review exports the marked In/Out range as a GIF. The on-canvas scrubber shows a thumbnail and timecode on pointer hover while paused. In Windows Chromium, decoded a six-frame GIF made from a 0.6-second range and checked that the live scrubber loaded a thumbnail.
- The branch includes the resumed Home, inspector, selection, frame and history work alongside the Make, Canvas and Review updates. The production web build passed. Physical phone and native desktop checks remain open.

### Explo_04 · Desktop review verification

- At `0b315e3`, the Windows Tauri WebView2 running the development frontend showed the paused scrub thumbnail and timecode on a generated MP4. In Video Review, the marked In/Out range downloaded to disk and decoded as a seven-frame, 320 × 180 GIF. Fit Board could place the scrub track behind the bottom tool dock. At 100% zoom the track was accessible.
- The packaged Windows binary launched. The tldraw license requirement blanked the canvas in the isolated profile, so the review workflow was verified with the development frontend in the native shell. The Windows installers and Intel Mac DMG built successfully in Actions run `50207901206`. Mac runtime testing and a licensed Windows packaged workflow check remain open.

### Explo_04 · Clickable video marks and desktop design sweep

- Selected paused videos list marks by time. Verified jumping between distinct times and duplicate timestamps, resolving, reopening and deleting in Edge with generated video. Production app build passed.
- Checked typography and horizontal overflow across 25 reference screens and 12 live routes at 1512 × 982. Edge reported DM Sans glyphs on Boards, Layers and dark History. Empty test boards limited comparisons of media-dependent states. Native and phone layouts were not retested.

### Board v1.11.1 · UI consistency, design-system dialogs/dropdowns, and desktop license screen

- Added a local runtime tldraw license screen for production Tauri desktop builds (`src/App.tsx`), keeping desktop local-only while allowing keys to be entered and updated from Home or the board menu.
- Completed a full 53-surface visual and computed-style audit on Windows across Light Mode, Dark Mode, and narrow viewports (`760px`), fixing 18 UI inconsistencies across [designSystem.css](src/designSystem.css), [BoardCanvasControls.tsx](src/BoardCanvasControls.tsx), [BoardImageTools.tsx](src/BoardImageTools.tsx), [App.tsx](src/App.tsx), and [folderImport.ts](src/folderImport.ts).
- Fixed Dark Mode frame title editing double-text and selection contrast in [designSystem.css](src/designSystem.css).
- Replaced all 5 native browser `prompt`/`confirm` calls with Board-styled Radix dialogs ([BoardActionDialog.tsx](src/components/BoardActionDialog.tsx)) and all 3 native `<select>` elements with a unified Radix select menu ([BoardSelect.tsx](src/components/BoardSelect.tsx)), unifying menu item and checkmark alignment across every dropdown in Light and Dark modes.
- Cleaned up media scrub bar previous/next buttons in [BoardMediaOverlay.tsx](src/BoardMediaOverlay.tsx) and [BoardVideoReviewWorkspace.tsx](src/BoardVideoReviewWorkspace.tsx) so frame stepping only appears when contextually useful.
- Verified: `npm run build` (`tsc && vite build && node server/package-site.mjs`), `cargo test` (`3 passed; 0 failed`), and visual screenshot re-verification across all affected surfaces. Private Site deployment remains to be triggered from a Codex session.

### Explo_04 desktop audit after v1.11.1 · 2026-12-18

- Reviewed the 25 reference screens. Checked live desktop Chrome at 1512 × 982 with generated images and WebM clips in an isolated profile. Inspected Boards, pages, settings, dark canvas, Layers, History, selection, drawing, naming, image tools, Arrange, Tidy, Crop, Cull, Compare, Review and Compare takes.
- Verified Tidy dismissal, square crop preview and Escape restoring 400 × 260 bounds, both entry points from Compare takes to Review and the return trip. The initial timecode stays inside the viewport. Production build and Site packaging passed.
- Remaining checks include native desktop, physical phone, licensed startup, connected imports and long-video export. This development milestone does not certify every interaction or publish a release.

### Design Explo_04 fidelity checklist · 2026-12-18

The desktop review above establishes coverage, not exact parity. Keep each pass open until its live states have been compared with the references.

1. [x] Compare shared desktop typography, spacing, icon sizes and component dimensions at 1512 × 982. See measured scope below.
2. [x] Exercise hover, active, disabled and keyboard focus states, including shortcuts and dismissal.
3. [ ] Compare every panel and dialog in dark mode, including nested menus and error states.
4. [x] Verify drawing, arrows, frames and advanced media interactions with generated fixtures.
5. [ ] Check responsive layouts, physical phones and packaged native desktop windows.

**Pass 1 · Shared desktop controls.** Chrome with generated media, 1512 × 982. The Boards heading (40 px, weight 500) and Layers panel (340 × 902) matched. Corrected and remeasured dock glyphs (18 px), header and Layers action glyphs (17 px), page trigger (13 px, weight 500), Pages menu (260 px wide), Arrange (272 × 468 with 34 × 30 alignment buttons), Tidy (340 × 415 with 14 px heading), and video transport (1080 × 40 with 16 px to Notes). Production build passed. Measurements cover these shared controls, not every icon path, content variation or state.

**Pass 2 · Desktop interaction states.** Tested in isolated Chrome at 1512 × 982 with generated images. Verified Pen hover, press and selection, disabled Undo/Redo and distribution controls, keyboard switching of canvas mode, Layers action navigation and lock/unlock, canvas Tab rename, and Escape focus return from Arrange, Compare and Cull. In Tidy, Enter activates the focused layout, Tab wraps both ways and Escape closes the nested sort menu before the panel. Production build passed. This covers the tested desktop paths.

**Pass 3 · Dark desktop audit.** Compared Canvas settings with the Explo_04 dark reference at 1512 × 982 in isolated Chrome. The live panel now matches its 320 × 449 px size and (1178, 62) position. Verified dots, lines, no pattern and switching back to light. Inspected Layers, Search, History, minimap, Style, Arrange, Tidy and its sort menu, Pages and its submenu, Rename, Delete confirmation (cancelled), Add links, backup, import progress and local Miro validation. Corrected duplicate prompt headings and separated destructive text from solid warning colors. Production build passed. Connected-service failures and native licensing dialogs remain unverified, so full dialog coverage is still open.

### Outstanding verification after the desktop dark-mode pass

- [ ] Pass 3: connected-service failures, including authentication, unavailable services and retry messages, plus native license prompts and errors. Local Miro validation alone does not cover these.
- [ ] Pass 5: responsive panels and touch on a physical phone, licensed packaged Windows startup and Mac runtime checks.
- [ ] Integration: connected imports, cross-device sync and long-video export. No production publication is implied by development branch verification.

**Pass 4 · Desktop canvas and media.** Tested isolated Chrome at 1512 × 982 with generated PNG and WebM fixtures. Production build passed.

- Fixed a crash when straightening highlighter strokes. Verified pen, highlighter, eraser, undo, marker and reload.
- Exposed arrow endpoints, dash, weights and colour on the selection bar. Checked straight, elbow and curved routing, dark selected-state contrast, endpoint toggles, styling and label persistence.
- Framed three images, named the frame, enabled auto grid, fit to contents, removed the frame while retaining all images and restored it with undo.
- Checked Cull picks, ratings and grid, four image comparison modes, swapping and advancing a round. Checked two-take wipe and offset, video notes, resolve/reopen and saving a drawing. Exported and decoded a two-frame 400 × 260 GIF. This short test does not cover long exports.

## Cloud workspace everywhere · 2026-12-18

**Goal:** Access and edit the same private Board workspace across Windows, Mac, phone browsers, and the Tauri desktop app on Rafael's own Cloudflare Worker + R2 + SQLite Durable Objects backend, preserving local-first speed and offline safety.

### Milestone 1 — Own Cloudflare Worker, Auth & Cross-Device Sync
- [x] Configure Cloudflare Worker (`cloudflare.config.ts`) with R2 bucket (`board-workspace`), SQLite Durable Object (`WorkspaceDO`), static assets, and observability (logs + traces), verified with `tsc -p tsconfig.worker.json` and `npm run worker:build` (`cf build`).
- [x] Implement built-in single-user Worker auth (`worker/index.ts`, `worker/workspace-do.ts`, `worker/webauthn.ts`, `worker/crypto.ts`): password + WebAuthn Passkey login (`HttpOnly` session cookies) and browser-approved revocable device tokens (`src-tauri/src/auth_store.rs` OS keychain), verified locally via 10/10 live `cf dev` smoke checks (setup bootstrap guard, session cookies, encrypted license round-trip, Tauri pairing + replay protection, CORS, R2 board sync, and token revocation).
- [x] Decouple `src/workspaceSync.ts` and `src/App.tsx` from the Site-only relative URL and `LOCAL_ONLY` desktop gate with `src/CloudAuthDialog.tsx`, verified with `npm run build` (`tsc && vite build && node server/package-site.mjs`).
- [x] Deploy the Worker (`board`, version `ec79bcf8`) and R2 bucket (`board-workspace`) to `https://board.orafacezar.workers.dev` with `BOARD_SYNC_ENCRYPTION_KEY` and `BOARD_BOOTSTRAP_SECRET` uploaded as Worker secrets; verified live owner setup, Passkey registration, inline license diagnostics, updated cloud license save, and active editing on `https://board.orafacezar.workers.dev`.
- [ ] Verify the compiled Tauri desktop binary + OS keychain pairing (`link.exe` not installed locally on Windows; covered by CI or when Build Tools are available) and phone browser sign-in/sync.

### Milestone 2 — Lazy Tiered Media & Unified Asset Store
- [x] Upload `sm` (`96px`) and `md` (`384px`) JPEG previews alongside SHA-256 originals in R2 (`/api/workspace/previews/<hash>/<sm|md>`), verified via live `cf dev` smoke check and production deploy (`418501d4`).
- [x] Switch cloud board opens to preview-first hydration (`src/lazyMedia.ts`, `src/workspaceSync.ts`) with prioritized background & on-demand original downloads (guarding `pushCloudBoard` against overwriting originals with previews and hydrating originals before `.board` backup export) plus a **Keep board offline** action in `src/CloudAuthDialog.tsx`.
- [x] Add Tauri disk-store read command (`read_media_original` in `src-tauri/src/media_store.rs`, `cargo test` 4/4 passed) so desktop reuses content-addressed disk originals before fetching from R2.

### Milestone 3 — Near-Realtime Live Sync (Durable Objects WebSockets)
- [x] Add `BoardRoomDO` (`worker/board-room-do.ts`, SQLite Hibernatable WebSockets, deployed & reconciled on Cloudflare) and `WorkspaceDO` single-use WS ticket auth (`POST /api/workspace/boards/:id/ws-ticket`, `GET /api/workspace/boards/:id/live`), verified with a live two-peer WebSocket patch broadcast smoke test.
- [x] Wire local-first IndexedDB live client (`src/liveBoardSync.ts`, `src/App.tsx`) streaming coalesced record diffs (~70ms) into `mergeRemoteChanges` with automatic reconnect, delta pull on new assets/revisions, and 3-way merge reconciliation for offline edits.

### Milestone 4 — 30-Day Trash, Named Versions & Orphan Media GC
- [x] Sync named version snapshots across devices (`/api/workspace/boards/:id/versions`, `src/boardVersions.ts`, `src/VersionHistory.tsx`) while keeping auto-snapshots device-local.
- [x] Add synced 30-day Trash (`WorkspaceDO` `board_trash` table, `DELETE /api/workspace/boards/:id`, `GET/POST/DELETE /api/workspace/trash`, `trashedIds` cross-device sync, and Trash restore/delete UI in `src/CloudAuthDialog.tsx`).
- [x] Add daily Cloudflare Cron trigger (`0 4 * * *`) + manual `POST /api/workspace/gc` orphan media & expired Trash cleanup (preserving all hashes referenced by active boards, Trash, and named versions with a 24h safety grace window).
- [ ] Real-device multi-device regression pass across Windows desktop, web browser, and iPhone (live WebSocket drag latency, lazy open timing on large MP4 boards, named version pull, and Trash restore).
