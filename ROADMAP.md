# BOARD — Development Roadmap

**Project status:** Milestone 0 baseline verified locally; private GitHub repository pending  
**Working name:** Board  
**Goal:** Reliable single-user FigJam-style creative canvas, with early high-fidelity Miro migration.

**Current release:** Board v0.4.1 moves video playback onto the media itself, with a centered play state and the browser's native playback bar, while retaining the custom inspector, configurable board backgrounds and grids, and media uploads up to 100 MB per file.

> **Status conventions:** `[ ]` not started · `[x]` verified complete. Check items only after testing, not merely after code is written. Version numbers are proposed milestones, not release promises.

## Milestone 0 — Foundation and baseline

**Goal:** A running editor in a private repository.

- [ ] Create or identify private `board` GitHub repository.
- [x] Initialize app from **current official tldraw starter** with React, TypeScript, and Vite (or confirm starter's actual supported setup).
- [x] Pin/record dependency versions and confirm applicable tldraw license/watermark requirements.
- [x] Document local setup and commands (`README.md`).
- [x] Confirm local development server starts.
- [x] Confirm production build runs without errors.
- [x] Commit an untouched, functional baseline.

**Acceptance:** App opens with stock tldraw editor and standard interactions; anyone with repo access can reproduce setup from README.

**Verification note (2026-11-23):** The official `create-tldraw` 5.6.2 CLI was attempted first but could not download its `basic` starter in this environment. The same official `tldraw/vite-template` source was cloned directly instead. The stock editor opened locally, a rectangle was created and selected, and the production build completed. The private GitHub remote remains intentionally pending until repository creation is explicitly authorized.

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
- [ ] Automatic local persistence and recovery after browser refresh/restart.
- [ ] Confirm imported image *bytes*, not just references, survive restart.
- [ ] Export a portable board backup including images/assets.
- [ ] Reimport that backup and compare objects, image quality, and layout.
- [ ] Document storage limits and what happens if browser data is cleared.
- [ ] Run production build and smoke tests.

**Acceptance scenario:** Paste at least 20 images, add text/shapes/connectors, rearrange and group, close the browser, reopen, and recover all objects with images intact. Export backup; restore it in a clean browser profile or second machine and confirm fidelity.

**Guardrail:** Keep default tldraw interface; no AI, account system, or custom styling.

## Board 0.2 — Miro import proof of concept

**Goal:** Validate high-fidelity editable migration on **one real board**.

### Discovery
- [x] Obtain one representative Miro board with legitimate user access (ideally images, texts, frames, arrows, shapes).
- [x] Review latest Miro API permission and access requirements and actual item/media endpoints.
- [ ] Inventory source objects, coordinate transforms, z-order, and image access.
- [ ] Compare API route with `.rtb` backup feasibility; choose a documented first route.

### Implementation
- [x] Build a read-only source extraction module; never alter the Miro board.
- [x] Convert supported objects to typed tldraw objects/assets.
- [ ] Copy image files to Board-managed storage; handle inaccessible resources explicitly.
- [ ] Preserve global position/size and overall layout with reasonable tolerances.
- [ ] Reconstruct text, frames, simple shapes, and connectors where feasible.
- [ ] Emit import report covering converted, approximated, failed, and unsupported items.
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
- [ ] Add cancel/retry and clear progress/error reporting.
- [ ] Add import regression fixtures using properly authorized/sanitized data.
- [ ] Ensure backup/export can move imported boards without Miro access.

**Acceptance:** Repeatable imports do not silently lose objects; asset integrity and spatial fidelity survive save/reopen/export/reimport. Known limitations are visible to the user.

## Board 0.4 — Original interface

**Goal:** Make the app feel purpose-built without undermining the editor.

- [ ] Set interaction/UI design principles from real usage friction.
- [ ] Introduce compact, restrained toolbar and navigation.
- [ ] Design contextual controls rather than permanent clutter.
- [ ] Support accessible focus, keyboard navigation, readable controls, and clear state.
- [ ] Test pasted images, selections, transforms, arrows, undo, persistence, and Miro imports after each UI change.
- [ ] Test on target desktop browser(s).

**Acceptance:** Clean professional interface; all previously verified behaviors remain working.

## Board 0.5+ — Refinement / optional capabilities

Consider based on actual use, not enthusiasm alone:

- [ ] Better media handling (GIFs, video, embeds) and asset management.
- [ ] Multiple-board search, templates, richer exports.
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

## First Codex task (copy into Codex)

> Read `PROJECT_BRIEF.md` and `ROADMAP.md`. Implement **Milestone 0 only**. Check whether a repository already exists before creating files or initializing anything. Use the current official tldraw starter, keep stock UI, document setup, verify basic editing and production build, and commit the baseline. Do not implement Miro migration, redesign the UI, add AI, deploy, or invoke paid APIs. Report the commit, versions, commands run, test results, and any blockers. If GitHub access or local setup is unavailable, explain exactly what is missing without claiming the milestone is complete.

---

*Update checkboxes only after verification. This document is a roadmap, not a claim of implementation.*
