# Board

Board is a single-user-first infinite canvas for visual thinking, research, creative direction, moodboarding, and organizing ideas. This repository currently contains the Milestone 0 foundation: the stock tldraw editor running in React, TypeScript, and Vite.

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

This milestone intentionally keeps the official stock tldraw interface and behavior. It does not yet add Board-specific persistence, backup/import, multiple boards, Miro migration, custom UI, accounts, collaboration, deployment, or AI features.

Dependency versions are pinned in `package.json` and fully resolved in `package-lock.json`.

## Licensing

The starter template is provided under the MIT license in [`LICENSE.md`](./LICENSE.md). The tldraw SDK has its own license, linked from the installed package and at <https://github.com/tldraw/tldraw/blob/main/LICENSE.md>.

For tldraw 5.6.2, internal development/testing is permitted under the SDK license. Production use requires an applicable trial or commercial license key, and the SDK includes license enforcement and watermark behavior. Review the current tldraw terms before any production deployment. No deployment is part of Milestone 0.

## Source baseline

The app was initialized from the official [`tldraw/vite-template`](https://github.com/tldraw/vite-template) basic starter after the `create-tldraw` CLI could not download that same template in this environment. The application code remains the stock starter:

- React + TypeScript + Vite
- Full-screen `<Tldraw />` component
- Default tldraw shapes, tools, and UI
