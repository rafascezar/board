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
- The interface belongs to Board: a restrained shadcn-inspired shell and themed tldraw controls. It may be redesigned, but canvas behavior must not regress.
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
- Mirror verified releases to the private GitHub repository.
- Publish functional changes to the existing private Site by default, preserving owner-only access. Documentation-only commits do not require a Site deployment.
- Do not introduce paid services, public access, destructive migrations, or materially different architecture without explicit approval.
- Existing local boards must remain backward-compatible or receive an explicit migration path.

## Current verified release

Board v0.5.7 is the current release as of November 24, 2026. The canonical live status and remaining work are in `ROADMAP.md`; do not treat this dated sentence as a substitute for checking `package.json` and Git history.


## Desktop direction · 2026-12-14

Target Windows and Intel Macs with Tauri 2 and Rust. Keep tldraw for editing, selection, undo, groups, snapping, native records, backups and Miro compatibility. Use WebGL2 for zoomed-out image previews. Chromium passed the 55–60 fps zoom target at 10,000 generated images. Reconsider a custom GPU engine if representative desktop workloads miss that target after tuning. Keep tldraw imports in any migration. Review production licensing before distribution.

Prioritize fast navigation, bulk import and organization for a solo image-heavy workspace with occasional video. Follow with media scrubbing, GIF stepping and link previews. Use portable backups for migration and verify originals before moving to file storage. Desktop authentication remains separate work.
