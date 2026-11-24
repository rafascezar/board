# BOARD — Project Brief

**Status:** Active private prototype; see `ROADMAP.md` for the current verified release
**Working name:** Board
**Primary user:** One designer; single-user-first  
**Product type:** Browser-based, editable infinite canvas for creative thinking

## 1. Vision

Build a dependable, personal FigJam-like application with an original, restrained interface. Optimize for **visual thinking, research, creative direction, moodboarding, and organizing ideas** rather than workshops, team facilitation, or multiplayer gimmicks.

This is intended to become a real daily-use tool, **not a demo or visual mockup**. Reliability of editing, image handling, and saving matters more than decorative polish.

## 2. Core principles

1. **Build on an existing editor engine.** Use tldraw rather than reinventing selection, transform handles, hit-testing, connections, and pan/zoom.
2. **Function before skin.** Start with stock tldraw interactions; customize the UI only after core functions and migration have been tested.
3. **Single-user-first.** No accounts, live collaboration, permission system, or team workspaces in the initial releases.
4. **Preserve the user's work.** Reliable local persistence, explicit export/import backup, asset ownership, and graceful failure are non-negotiable.
5. **High-fidelity Miro migration is a strategic requirement.** Prioritize movable images, original image quality, spatial layouts, text, frames, and editable shapes.
6. **Incremental, reversible changes.** Small milestones, explicit acceptance criteria, regression testing, and version control.
7. **Zero paid dependencies by default.** Do not introduce paid APIs, deployment costs, or subscriptions without explicit permission.
8. **Keep an eventual AI command layer possible.** Prefer clean editor APIs and structured operations, but do not add AI to the MVP.

## 3. User experience

A quiet, professional workspace with maximum canvas space: white or neutral canvas, compact tools, crisp iconography, restrained typography, minimal permanent panels. Prioritize direct manipulation and keyboard shortcuts. Think **FigJam-level utility**, not a clone of its visual identity.

Expected typical workflow:

1. Open a board and drop/paste in multiple visual references.
2. Arrange and resize references freely.
3. Add editable titles, annotations, shapes, connectors, and optional frames.
4. Save automatically; close and reopen without losing content.
5. Export a portable backup and restore it in another browser or computer.
6. Later: migrate full existing Miro boards into editable Board documents.

## 4. Technical starting point

**Implemented foundation:**
- React + TypeScript + Vite, using the current **official tldraw starter/SDK**.
- tldraw for canvas rendering, selection, interaction, shapes, assets, and editor API.
- IndexedDB or tldraw's supported browser persistence for local saves (confirm persistence of image binaries, not just object metadata).
- Git + **private GitHub repository**, suggested name `board`.
- Minimal dependencies. Follow current official docs and licensing conditions; do not assume SDK or API details from this brief are current.

**Architecture guidelines:**
- Separate editor state, board serialization, image/asset storage, import adapters, and UI chrome.
- Prefer stable typed data models and documented migration paths for future schema upgrades.
- Keep imported images in Board-managed storage: never rely only on expiring Miro image URLs.
- Plan for explicit local export/import of board **plus assets** (portable bundle or equivalent), with a documented version number.
- Avoid unnecessary authentication, backend services, cloud data storage, and AI integration. The current private static deployment is only the application shell; user boards remain browser-local.

## 5. Core feature scope (Board 0.1)

- Infinite canvas, smooth pan and zoom.
- Selection, move, resize, rotate where supported, multi-select, grouping, duplication.
- Images via drag/drop and paste, with correct sizing and persistence.
- Text, shapes, arrows/connectors, freehand drawing.
- Undo/redo and keyboard shortcuts.
- Local automatic save and reliable reload.
- Portable export and import backup, including image assets.
- A simple way to create/open more than one board (can be deferred to a small 0.1.x step if it complicates initial validation).

**Explicitly out of scope for the MVP:** realtime collaboration, accounts, extensive embeds, public sharing, advanced animations, plugins, and AI operations. Board now has custom editor chrome; preserve core tldraw behavior while evolving it.

## 6. Miro migration (early priority, not optional long-term)

### Desired outcome

Given an existing Miro board, create a new Board document with the **same overall composition and as many independently editable elements as possible**. Do not flatten it to one screenshot.

### Preferred import routes

1. **Miro URL/API (preferred to investigate first):** authenticated, read-only extraction of supported objects and image assets. Verify current API permissions, endpoints, pagination, rate limits, and media-download behavior.
2. **Miro `.rtb` backup (research track):** inspect an actual user-provided backup and feasibility; format is proprietary, and fidelity cannot be promised without testing.
3. **PDF/image import (fallback):** preserves appearance but is not considered successful *editable* migration.

### Target mapping

| Miro item | Board target | Priority | Caveat |
|---|---|---|---|
| Uploaded images | Independent image objects with owned image files | Critical | Validate full-resolution retrieval and auth/expiry |
| Object positions/sizes | Correct global layout and scale | Critical | Account for coordinate systems and transforms |
| Text | Editable text | Critical | Formatting may need approximation |
| Basic shapes | Editable shapes | High | Unsupported shapes may need approximations |
| Sticky notes | Editable notes | High | Preserve content and approximate styling |
| Frames | Frames with corresponding spatial membership | High | Validate nesting and z-order |
| Arrows/connectors | Editable lines/connectors | Medium | Endpoint bindings may need reconstruction |
| Comments, widgets, exotic embeds | Import report and sensible fallbacks | Later | May be unsupported or not API-accessible |

### Import engineering requirements

- Start with **one representative real board**, supplied with appropriate access by the user.
- Inventory source item types, media accessibility, transforms, layers, and board size *before* implementation assumptions.
- Use pagination, bounded concurrency, retries, and careful handling of API limits.
- Preserve original board untouched. Never mutate Miro as part of import.
- Copy downloadable assets into Board's own durable storage.
- Provide an **import report**: counts by type, successful conversions, approximations, missing assets, and unsupported objects. Never silently discard elements.
- Preserve relationships and placement within practical tolerance; compare imported canvas with source screenshot(s).
- Support incremental testing with large boards and hundreds of images without freezing the UI.
- Confirm the current Miro plan/API access limitations; do not promise perfect 1:1 imports.

## 7. Custom UI (after import proof of concept)

Minimal top-level toolbar, optional unobtrusive board navigation, contextual property controls, compact bottom canvas controls. Avoid clutter and heavy permanent panels. Establish interaction and accessibility quality before aesthetic refinement.

No mandate to copy FigJam pixel-for-pixel. Borrow its utility, not its brand or interface assets.

## 8. Future AI-native operations

Eventually allow ChatGPT (or an integrated model) to **inspect a structured view of the canvas and issue typed editor operations** such as create, move, group, label, align, annotate, and summarize. Example: “Organize these references into three visual directions and title each section.”

Use a **preview → approve → apply** workflow for substantial changes, transactional operations where possible, and undo support. Do not assume AI can reliably infer visual meaning without image-access provisions, explicit model permissions, and testing.

## 9. Definition of success

The app becomes useful when the user can place and arrange a substantial number of reference images, annotate them, close the app, reopen it, and trust that the entire board is intact. The next major success is a verified Miro import retaining the source board's image quality and spatial relationships while preserving editability.

## 10. Instructions for Codex

1. Read this file, `DECISIONS.md`, `ROADMAP.md`, and `AGENTS.md` before writing code.
2. Inspect any existing repository first; **do not initialize a replacement project over existing work**.
3. Check current official tldraw and Miro documentation for version-specific APIs and licensing.
4. For each task, propose a small implementation plan, execute only the requested milestone, run appropriate tests/build checks, and report what actually passed.
5. Preserve verified tldraw behavior beneath Board's current custom shell and controls.
6. Make no paid-service calls, public deployments, third-party account changes, or destructive migrations without explicit permission. Continue publishing verified functional changes to the already-authorized owner-only Site unless the user asks otherwise.
7. Surface blockers and fidelity limits. Never describe a partial import as complete.
8. Maintain brief implementation notes, record lasting choices in `DECISIONS.md`, and update milestone status in `ROADMAP.md` as work is verified.

---

*This is the product brief, not proof of the current implementation. Use `DECISIONS.md`, `ROADMAP.md`, `package.json`, and Git history for current state.*
