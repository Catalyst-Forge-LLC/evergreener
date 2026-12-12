# Agent guardrails (Evergreener)

This file is for any coding agent that lands in this repo.

- Evergreener is a local-first freshness scanner and the public sibling of BugSweeper. The engine and the UI read a git repo or a `runs/` directory. They do not modify the repositories under scan. The only write in a runs directory is `.evergreener-triage.json`.
- Outbound network calls stay off unless `--network` is passed.
- The project record is `appledger/`. Do not copy a ForgeTrail methodology tree into this repo.
- Use pnpm. The dashboard binds `127.0.0.1`. Choose the LocalSlip lease when the spine is scaffolded. BugSweeper already uses ports 5213 and 5214.
- The npm package is public MIT, from the repository root. Do not publish until the operator asks.
- Do not push unless the operator asks.
- Commit after substantive work. Use a plain message.
- Follow `docs/v1-spec.md` and `docs/PHASE_1_BRIEF.md`. The brief is a draft until the operator locks it. Do not scaffold the app before that lock.
