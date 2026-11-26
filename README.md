# Board

Board is a single-user-first infinite canvas for visual thinking, research, creative direction, moodboarding, and organizing ideas. The current prototype uses tldraw 5.6.2, React, TypeScript, and Vite.

## Versioning

Board follows semantic versioning (`major.minor.patch`). The canonical version is the `version` field in `package.json`; the interface and browser title always render it together with the product name, such as `Board v0.2.0`. Increment the patch for fixes, minor for backward-compatible features, and major for incompatible document or workflow changes.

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

## Portable backups

Open a board and select **Board backup → Download backup**. The dated `.board` file contains the editable canvas, its settings, and the original bytes of locally stored or embedded media. Save it in a private folder such as Dropbox. From **Home → Restore backup**, select the file to create a separate board in the current browser. Each transfer uses the file you select.

## Dropbox workspace sync

Board v0.8.2 sends explicit form-encoded OAuth requests and surfaces authorization errors on return from Dropbox.
Board v0.8.3 applies the Dropbox request handling to file sync and displays sync failures in Home and the canvas.

Connect Dropbox once under **Dropbox → Connect Dropbox** using the App Key from the existing scoped App Folder app. The previous pilot key is prefilled on the browser that set it. Authorize the app again to grant persistent access. The OAuth redirect is `https://board-pessoal.orafacezar.chatgpt.site/`. The app uses `files.metadata.read`, `files.content.read`, and `files.content.write`.

The same private Site sign-in loads the connection on other devices. The first sync uploads existing local boards from the active browser. New and edited boards sync automatically while the app is open. Home lists Dropbox boards and downloads each board and its media when opened. Local edits survive revision conflicts and can be opened alongside the remote version. Removing a local board leaves its Dropbox copy available.

The Sites Worker requires the private R2 binding `BUCKET` and a secret `BOARD_SYNC_ENCRYPTION_KEY` containing a base64-encoded 32-byte key. The server stores the Dropbox refresh token encrypted under the signed-in Site user ID. Board documents and media stay in the Dropbox App Folder and browser. Never rotate the encryption key without migrating the encrypted connections.

Board v0.8.4 uses Dropbox’s documented GET download and query arguments for content requests.

Board v0.8.5 streams downloads through server-side Dropbox temporary links and keeps uploads running when a remote board cannot be read.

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

The project uses a tldraw hobby/evaluation license supplied by the user at runtime. The key is stored only in that browser and is not committed to source. The tldraw dependency is pinned in `package.json`; review its current upstream terms before future major upgrades.

## Source baseline

The project began from the official tldraw Vite baseline, briefly evaluated Excalidraw, and returned to current tldraw after the user obtained a hobby/evaluation key:

- React + TypeScript + Vite
- Full-screen tldraw canvas
- Solid, neutral default shapes
- Portuguese interface
- Automatic local saving in the versioned Board document format
