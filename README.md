# Board

Board is a single-user-first infinite canvas for visual thinking, research, creative direction, moodboarding, and organizing ideas. The current prototype uses Excalidraw with neutral solid styling, React, TypeScript, and Vite.

Product decisions and planned work live in [`PROJECT_BRIEF.md`](./PROJECT_BRIEF.md) and [`ROADMAP.md`](./ROADMAP.md).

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

This prototype supports the standard Excalidraw canvas tools, automatic browser-local saving, and a first read-only Miro import pass for text, shapes, frames, images, and placeholders for unsupported items. It does not yet add portable backup/import, multiple boards, accounts, collaboration, cloud synchronization, or AI features.

The saved document uses Board's own versioned envelope (`board.document.v1`). It contains a neutral list of objects and assets plus an Excalidraw-specific payload for exact scene restoration. This is the first portability boundary for replacing the rendering engine later.

Browser-local data belongs to the current browser profile. Clearing site data removes it. Large image collections still need IndexedDB-based storage and portable backups before this is considered dependable storage.

Dependency versions are pinned in `package.json` and fully resolved in `package-lock.json`.

## Licensing

The project and Excalidraw component use the MIT license. The Excalidraw dependency is pinned in `package.json`; review its current upstream terms before future major upgrades.

## Source baseline

The project began from the official tldraw Vite baseline, then moved to Excalidraw after the production license requirement was evaluated for this personal web app:

- React + TypeScript + Vite
- Full-screen Excalidraw canvas
- Solid, neutral default shapes
- Portuguese interface
- Automatic local saving in the versioned Board document format
