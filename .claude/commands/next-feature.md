---
description: Run one iteration of the development loop (pick next feature from docs/FEATURES.md, build, test, record, open PR)
---

Run ONE iteration of the development loop defined in `CLAUDE.md` §6.

1. Sync `main`, read `docs/FEATURES.md` and the newest entries of `docs/TASKS.md`.
2. Pick the first `IN_PROGRESS` row, else the first `TODO` row whose dependencies are all `DONE`.
   If the row needs an owner decision that isn't recorded, mark it `NEEDS_OWNER`, write the question in `docs/TASKS.md`, and pick the next one.
3. Mark it `IN_PROGRESS`, create branch `feat/<ID>-<slug>`.
4. Plan the classes/files (reuse `packages/core` base classes and existing services).
5. Implement with tests.
6. Run `pnpm lint && pnpm typecheck && pnpm test` (+ `pnpm build` if apps changed) until green.
7. Update `docs/FEATURES.md` (status + note) and add a `docs/TASKS.md` entry from its template.
8. Commit, push, open a PR `<ID>: <feature>` with acceptance criteria as a checklist.
9. Report: feature done, PR link, next feature in line, any owner questions.

$ARGUMENTS
