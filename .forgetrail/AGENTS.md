# Agent guardrails (Evergreener)

This file is for any coding agent that lands in this repo.

- Evergreener is a local-first scanner for anything in a repo that has gone stale (dependencies, outdated approaches, runtimes and CI, docs, facts, agent files; not bugs, and not only docs) and the public sibling of BugSweeper. The engine and the UI read a git repo or a `runs/` directory. They do not modify the repositories under scan. The only write in a runs directory is `.evergreener-triage.json`.
- Outbound network calls stay off unless `--network` is passed.
- The project record is `appledger/`. Do not copy a ForgeTrail methodology tree into this repo.
- Use pnpm. The dashboard binds `127.0.0.1` on LocalSlip lease `evergreener`, port 5215. The docs site uses `evergreener-site` on port 5216.
- The npm package is public MIT, from the repository root. Do not publish until the operator asks.
- Do not push unless the operator asks.
- Commit after substantive work. Use a plain message.
- Follow `docs/PHASE_1_BRIEF.md` (locked) and `CONTEXT_PROMPT.md`. The workspace command is `evergreen-all`.
