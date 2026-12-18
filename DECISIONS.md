# Board — Durable Decisions

This file records decisions that future work must preserve unless Rafael explicitly changes them. It complements `PROJECT_BRIEF.md` (product intent) and `ROADMAP.md` (status and planned work).

## Product and audience

- Board is a private web app for one person: Rafael. Do not add teams, collaboration, public sharing, accounts, or permissions unless explicitly requested.
- The main use cases are visual research, moodboards, creative direction, and organizing references.
- Reliability, image fidelity, responsive navigation, and preservation of work take priority over decorative features.
- The production Site must remain owner-only/private.

## Canvas engine and interface

- tldraw is the selected canvas engine. Excalidraw was prototyped and rejected because its visual language and text/shape semantics were a poorer fit.
- Use tldraw-native records and behavior where practical so saved documents remain compatible and editable.
- The interface belongs to Board: a quiet Swiss Gallery design system (inspired by Cosmos.so, set in Helvetica / neo-grotesque sans, strictly achromatic chrome with `#e92784` reserved exclusively for spatial guides/handles). See `DESIGN_SYSTEM.md` for tokens, the `40px` chrome pill height grid, and component rules. Canvas behavior must not regress.
- Text-only objects and labeled shapes are distinct and both are important.
- Board uses an extended camera range of 0.5%–800% and faster-than-default zoom acceleration for large boards.
- Stroke width currently maps to tldraw's four native sizes rather than a custom continuous schema.

## Storage, privacy, and secrets

- Board is local-first. Boards and imported media are stored in the current browser profile through tldraw/IndexedDB.
- Browser-local does not mean a normal Windows folder. Clearing browser/site data can remove boards.
- Portable backup and restore, including assets, remains the highest-priority storage gap.
- The application limit is 100 MB per media file. Do not lower it silently.
- The tldraw license key is entered at runtime, encrypted in the private Site workspace, and cached locally.
- Miro access tokens are runtime-only, read-only, and must never be committed, logged, or persisted by Board.
- Never commit credentials, tokens, user board data, imported media, or private Miro exports.

- Portable backups use a versioned `.board` file with a tldraw document, board settings, and media bytes. Restore writes a new local board before adding it to Home. The same file can be carried between devices through private storage.

- Workspace synchronization uses the owner-only Site sign-in and private R2 storage. Board documents are revision-checked and original media is stored separately by content hash. Local boards and portable backups remain available.

## Media behavior

- GIF and MP4 objects must arrive paused, remain paused after refresh, and start only after explicit user playback.
- Both media types use persistent, visible play/pause controls.
- Original media bytes should be retained where the platform permits; changing canvas display size must not reduce source resolution.

## Miro migration

- Import is read-only and must never mutate the source Miro board.
- Preserve global composition, object size/position, original image quality, and editability as far as the API permits.
- Images must be copied into Board-managed assets rather than relying on expiring Miro URLs.
- Frames, text, labeled shapes, fill/outline state, and sticky-note content should remain editable.
- Unsupported or failed items must be reported rather than silently discarded.
- Large imports use pagination, retries, bounded concurrent downloads, and phase-aware progress with a measured remaining-time estimate.
- Reducing an image's displayed canvas dimensions is acceptable when needed; reducing its stored resolution during import is not.

## Development and releases

- Use semantic versions from `package.json`, and always display the version with the product name as `Board vX.Y.Z`.
- Increment the patch version for fixes and small compatible improvements; use minor/major versions for broader or incompatible changes.
- Every functional release must update `README.md` and `ROADMAP.md`, pass the production build and relevant checks, be committed, and receive a matching Git tag.
- Publish verified source releases and their Git tags to the public GitHub repository, rafascezar/board.
- Publish functional changes to the existing private Site by default, preserving owner-only access. Documentation-only commits do not require a Site deployment.
- Do not introduce paid services, public access, destructive migrations, or materially different architecture without explicit approval.
- Existing local boards must remain backward-compatible or receive an explicit migration path.

## Current verified release

Board v1.11.0 is the current release as of December 17, 2026. The canonical live status and remaining work are in `ROADMAP.md`; do not treat this dated sentence as a substitute for checking `package.json` and Git history.


## Desktop direction · 2026-12-14

Target Windows and Intel Macs with Tauri 2 and Rust. Keep tldraw for editing, selection, undo, groups, snapping, native records, backups and Miro compatibility. Use WebGL2 for zoomed-out image previews. Chromium passed the 55–60 fps zoom target at 10,000 generated images. Reconsider a custom GPU engine if representative desktop workloads miss that target after tuning. Keep tldraw imports in any migration. Review production licensing before distribution.

Prioritize fast navigation, bulk import and organization for a solo image-heavy workspace with occasional video. Follow with media scrubbing, GIF stepping and link previews. Use portable backups for migration and verify originals before moving to file storage. Desktop authentication remains separate work.


## Media storage, custom link cards, and offline intelligence · 2026-12-14

- Desktop media originals are stored content-addressed by SHA-256 under `app_data_dir/media/originals/` with 3 pre-generated JPEG preview tiers (`sm: 96px`, `md: 384px`, `lg: 1280px`) in `app_data_dir/media/previews/`; web mode uses an equivalent IndexedDB preview cache (`board.previews.v1`).
- Rich link cards and click-to-play embeds (YouTube HD, Vimeo, Figma, Loom, Spotify, SoundCloud) use a custom tldraw `board-link` shape registered via `TLGlobalShapePropsMap`, keeping documents serializable and editable without external paid APIs.
- Auto-tagging and visual similarity/duplicate detection run 100% offline on-device (color/orientation/resolution heuristics and 64-bit perceptual dHash) with zero external AI/API calls.
- Smart Autoplay is opt-in and off by default, preserving the durable rule that GIFs and MP4s arrive paused on open and refresh.

## Local history · 2026-12-15

Keep the newest 50 document versions per board in local IndexedDB. Save the current state before restoring, retain referenced originals during cleanup, and reopen media paused. Versions are local to this profile and separate from cloud revisions and portable backups.

## Untrusted content and cloud conflicts · 2026-12-15

- The desktop webview runs under a content security policy (`src-tauri/tauri.conf.json`): scripts only from the app itself (no inline scripts or `eval`), iframes only from the supported embed players, and no plugins. Add a host to `frame-src` and to `EMBED_HOSTS` in `BoardLinkCardShape.tsx` together when adding an embed provider.
- Treat every shape prop as untrusted because boards arrive from backups, cloud pulls and pastes. Link cards load only `https` embeds on known player hosts, in a sandboxed iframe, and open only `http(s)` links. Imported HTML (Miro) is parsed with `DOMParser`, never assigned to `innerHTML`.
- Resolving a cloud conflict never discards local work. The conflicted board stays in Home as "(local copy)" with a new cloud id and syncs as its own board; the latest cloud version is added beside it.

## Interface design pass · 2026-12-15

- Board's own selection bar is the single selection toolbar. It floats above the selection like tldraw's contextual toolbars; tldraw's `ImageToolbar` and `VideoToolbar` are disabled. Add selection actions to this bar rather than re-enabling tldraw's.
- Canvas text uses DM Sans through tldraw's `sans` font in `boardThemes`, and `sans` is the default font for new shapes. Never rewrite the font of existing shapes without the user's action.
- Home thumbnails are schematic renders (largest 200 items, from the cached 96/384 px previews) stored in the `board.thumbnails.v1` IndexedDB store. They never embed originals, so they stay cheap on 10,000-image boards, and they are a local cache: not part of backups, versions or cloud sync.

## Groups · 2026-12-15

- Groups are glue: their items move and scale together, and a group adds nothing visible to the board (no name, background or frame look). Named, visible containers are frames. Don't give groups titles or fills.
- Keep tldraw's native `group` shape for data, undo, backups and Miro import. Because it is a core shape that cannot be replaced through `shapeUtils`, `src/boardGroups.tsx` patches only its indicator path (solid instead of dashed) and its focused outline (faint hairline). Recheck this patch when upgrading tldraw.
- When exactly one group is selected, arranging means arranging its direct children (`getArrangeShapes` in `boardPowerTools.ts`); new selection-wide tools should use that helper. A group selected together with other items stays one unit.

## Frames · 2026-12-15

- Frames are Board's visible, named sections of a board. Groups remain invisible glue.
- Present mode was removed at Rafael's request. Don't reintroduce a slideshow mode without asking.
- `BoardFrameShapeUtil` (`src/BoardFrameShape.tsx`) extends tldraw's frame and keeps its data, clipping, title editing and Miro mapping. It only changes how the title scales, and adds auto-grow: when a lone selected frame's contents are arranged past its edge, the frame grows right/down. It never shrinks or moves a frame automatically; Fit to contents is the explicit action.
- A lone selected frame is arranged like a lone group: its direct children are the targets (`getArrangeShapes`).

## Styling · 2026-12-15

- Styling lives in one Board-owned Style menu in the selection bar (`src/BoardStyleMenu.tsx`); keep tldraw's `StylePanel` disabled. The menu is driven by tldraw's shared styles, so new tldraw style props only need a row.
- Every style choice applies to the selection and to the next shapes, as one undo step.
- The palette shows a muted subset of tldraw's named colours; don't add custom colour values to shapes (they wouldn't survive Miro mapping, backups or dark mode). Magenta stays reserved for spatial guides.
- Frame background and title size are Board settings stored in the frame's `meta`; a frame's tint uses its native `color` prop.

## Piles · 2026-12-15

- A pile is a display state of an ordinary group, not a new shape type: the children really move, and their spread layout is kept in the group's `meta.boardPile` so backups, sync and Miro export paths need nothing new.
- Pile and Spread are explicit, animated, one-step-undo actions. A pile is arranged as one unit until it's spread.
- Pile layouts are deterministic per item id; don't use `Math.random` for them.

## Home · 2026-12-15

- Privacy is stated once on Home (the Local only pill, or the cloud button on the Site). Don't add more privacy badges.
- Board actions on Home live in a per-card "⋯" menu. "Remove from Home" only drops the board from the list; its local data stays recoverable.
- Duplicate is a backup restored straight away (same document and media, new id and storage), so it adds no second copy path to maintain.
- Search and sort appear only from six boards. Below that they're clutter.

## Canvas background · 2026-12-15

- The background pattern (dots by default, lines, none) is drawn by Board and is independent of tldraw's grid mode, which now only means "snap to grid". Pattern spacing equals the snap size so snapped items sit on dots.
- Canvas settings (colour, pattern, spacing, snap, dark) are per-board settings, not document edits: they're kept out of undo.
- Light/Dark is a Mode row in the Canvas menu and the header moon button (Rafael wants the one-click toggle). Each mode has its own background palette, and a board remembers one colour per mode (`background`, `darkBackground`).
- New boards start with snapping off, as in FigJam. Existing boards keep their stored choice.

## Naming, video controls, cropping & clipboard · 2026-12-16

- User-assigned item names live in `meta.boardName` (separate from `meta.boardFileName`, which unfinished-import resume depends on). Downloads, Layers, Search, Sort, Focus View, and still-frame captures (`<source>_F#`) prioritize `meta.boardName` and fall back to the original filename while preserving the real file extension.
- On-canvas name pills default to **Hover** (selected or hovered) with a 20% opacity pill background and 100% opaque text; `Shift+N` toggles Names between Always and Off, `Shift+L` toggles `VIDEO`/`GIF` badges On and Off, and single-clicking a pill edits inline.
- Video shapes disable tldraw/browser native `<video controls>` (`BoardVideoShapeUtil.canEdit() => false`) so Board's bottom scrub bar is the single player; double-clicking a video enters Board's interactive 8-handle crop mode instead of spawning text.
- Video crop state lives in `meta.boardCrop` (non-destructive, zero tldraw schema migration required) and is rendered inside `.tl-video-container` without overriding `.tl-counter-scaled`.
- Paused video timestamps (`shape.props.time`) and GIF frame indices (`meta.boardGifFrame`) are persisted with `{ history: 'ignore' }` plus a synchronous `localStorage` fallback (`board.media-pause.v1`) so paused canvas thumbnails survive immediate reloads without polluting Undo.
- `Ctrl+C` writes both `<div data-tldraw>` (version 2) and OS-friendly payloads (`image/png` in browsers; native `CF_HDROP` / `NSPasteboard` renamed files in Tauri). Board's capture-phase `paste` handler prioritizes `<div data-tldraw>` over companion PNG/file entries so Board-to-Board pastes keep full videos, GIFs, names, and crops intact.

## Sandbox canvas design · 2026-12-17

- Board remains a private, single-user canvas. The design uses monochrome chrome with a bottom tool dock and solid, joined Layers selections.
- Viewpoints derive from top-level frames in spatial reading order. Pick and Reject flags and video review data belong to existing shape metadata so they travel with the document. Opening video review is temporary interface state.
- Auto grid is opt-in per frame. Review drawings store normalized frame coordinates, and ratings stay on the reviewed shape. Comparing a saved version reads its records without restoring it.

## Cloud workspace & everywhere access · 2026-12-18

- Board's multi-device sync moves to Rafael's own Cloudflare Worker, R2 bucket, and SQLite Durable Objects on a custom domain, serving web browsers (Windows, Mac, phone) and the Tauri desktop app from one private single-user workspace while starting on Cloudflare's Free tier (10 GB R2, zero egress fees, SQLite DOs; paid \$5/mo Workers plan allowed later if usage grows).
- Authentication is built into the Worker: Passkey (WebAuthn, bound to the custom domain) and password login issue `HttpOnly` session cookies for web/phone, and browser-approved revocable device tokens are stored in the OS keychain for Tauri desktop. Legacy Site `oai-authenticated-user-id` auth remains supported while transitioning.
- Media syncs lazily in tiers from day one: `sm` (`96px`) and `md` (`384px`) previews upload alongside SHA-256 content-addressed originals so boards open quickly on phones and new machines, fetching original bytes on demand (with an explicit per-board offline option). Desktop media resolves through one content-addressed disk store instead of duplicating originals in IndexedDB.
- Sync remains local-first: edits always commit immediately to IndexedDB/local storage. When online, a per-board Durable Object WebSocket streams record-level diffs within ~1s; offline edits reconcile on reconnect using 3-way record merge (`merge-board.mjs`) with non-destructive `(local copy)` conflict fallback.
- Synced workspace state covers boards, canvas settings, media, synced deletes (30-day Trash), named version snapshots, and the encrypted tldraw license. Auto-snapshots, camera/viewport state, and Home card thumbnails remain device-local.
- Deleted boards move to a 30-day Trash before permanent removal; automatic R2 orphan media garbage collection preserves any blob still referenced by active boards, Trash, or named versions.

## Board identity

Rafael selected study 03, Pinwheel. Pair the monochrome mark with Board in DM Sans. Keep the lime presentation accent outside application chrome.
