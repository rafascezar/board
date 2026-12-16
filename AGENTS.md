# Instructions for Codex and future agents

Before changing this repository, read these files in order:

1. `PROJECT_BRIEF.md` — product intent and boundaries.
2. `DECISIONS.md` — durable choices that must be preserved.
3. `DESIGN_SYSTEM.md` — visual language, tokens, sizing grid, and UI standards.
4. `ROADMAP.md` — current verified status and priorities.
5. `README.md` — setup, release history, storage, and licensing.

Then inspect `package.json`, Git status, recent commits, and the relevant source files. The repository and documents are the source of truth; chat history is supplemental.

## Working rules

- Preserve unrelated user changes in a dirty worktree.
- Use small, reversible changes and verify proportionally to risk.
- Do not claim a feature or migration is complete without evidence.
- Update `ROADMAP.md` only for work that was actually verified.
- Record any new lasting product or architecture decision in `DECISIONS.md`.
- For functional releases, follow the versioning, testing, Git tagging, public GitHub release, and private Site publication rules in `DECISIONS.md`.
- Never expose or persist secrets, tokens, license keys, private board data, or imported user assets.
- Maintain the private, single-user, local-first product model unless Rafael explicitly changes it.

## Starting a new chat

A future chat can resume with: “Open the Board repository. Read `PROJECT_BRIEF.md`, `DECISIONS.md`, `ROADMAP.md`, `README.md`, and `AGENTS.md`, then inspect Git status and continue from the current release.”


## Onlook progress tracking

In the Onlook workspace, always check Page 1 → Action plan (../plan.html) before choosing work. Compare the phase and its completion criteria with ROADMAP.md and the running app. After verification, update both records and report the current phase and remaining checks. Windows testing can wait for access while independent Mac work proceeds.

After every verified milestone, commit and publish code and progress notes to the active development branch on GitHub. Verify the remote branch and disclose any gap. The configured rafascezar/board repository was public on 2026-12-14. Exclude secrets, local paths, private documents, user media and test artifacts.
