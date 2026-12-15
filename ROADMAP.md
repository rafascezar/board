# BOARD — Development Roadmap

**Project status:** Active private prototype with local-first storage and a private Sites deployment.
**Working name:** Board  
**Goal:** Reliable single-user FigJam-style creative canvas, with early high-fidelity Miro migration.

**Current release:** Board v0.9.6 replaces the default page menu, drawing dock, and quick actions with a header page shelf and Board-owned drawing, selection, camera, and history controls.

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
- Board-owned stroke-width slider using tldraw-native size levels.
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
