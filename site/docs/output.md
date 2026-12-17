---
title: Output
description: "What a run writes, and how to read the run label."
---

`evergreen` refuses to write inside the scanned repo. The default `--out` is `./runs/<repo>` under the current working directory, where `<repo>` is the checkout's basename. Pass `--out` when that default would land inside the repo, which it does if you scan `.` from inside it.

## One repository

| File | What it is |
| --- | --- |
| `EVERGREEN.md` | The human report. The second line is the run label. Then Mechanical, Confirmed judgment, Uncertain, Rejected, Advisories, and Public readiness. |
| `summary.json` | Counts, the `run` record, `advisories`, and `public_readiness`. This is what the dashboard reads. |
| `files/*.json` | One record per scanned file: `file`, `sha1`, `status` (`ok`, `error`, or `parse_error`), `surface`, `level`, `passes`, `engine_version`, and `findings`. |

`summary.json` also has `repo`, `repoRoot`, `generated_at`, `model`, `eligible`, `scanned_ok`, `errored`, and `pending`. Freshness counts are `mechanical`, `confirmed`, `uncertain`, `rejected`, and `unverified`. `surfaces` is a score per pass, or `null` when that pass was not examined. Advisory and public-readiness findings stay out of those scores.

A finding has `lane`, `check`, `severity`, `confidence`, `file`, `lines`, `title`, `surface`, `evidence`, and `suggested_update`. Judgment findings add `verification` (`verdict` of `confirmed`, `uncertain`, or `rejected`). A confirmation that never called a tool is stored as uncertain.

Each finding in the report is a severity, a `file:line` location, a title, and the evidence on the next line. The home page shows a shortened example.

## The run label

`run.label` is one sentence, also printed as the second line of `EVERGREEN.md`. It is built from the run record, not from a guess.

| Piece | Where it comes from |
| --- | --- |
| Level and name | `Level 2 (targeted)`. Names are `offline`, `targeted`, `audit`, `architecture`. |
| Fallback | `Level 1 (fell back from 2: no model found)` when a defaulted Level 2 had no model. Judgment disabled in config uses `config checks.judgment is false`. |
| Pass subset | `, pass docs, agents` when you did not ask for every pass. Omitted when all eight ran. |
| Network | `network on` or `network off`. A Level 1 run with the network says `Level 1 (mechanical), network on`, so the label does not call that run offline. |
| Advisories | When `--network` ran the OSV check: a count, and new or resolved when a baseline existed. |
| Not examined | A pass whose checks could not run at this level, plus `judgment checks (needs a model)` after a no-model fallback. |
| Partial | A pass that ran, but still has a check that needs a higher level or `--network`. |

Examples:

- `Level 1 (fell back from 2: no model found), network off. Not examined: judgment checks (needs a model).`
- `Level 1 (mechanical), network on.`
- `Level 2 (targeted), network off. Not examined: data. Partial: docs, deps.`

`data` is not examined at Level 2 because aging data models start at Level 3. `docs` and `deps` are partial with the network off because dead links, registry checks, and advisories did not run, and some judgment checks in those passes need Level 3. A partial pass is not a clean pass.

`run` also stores `level`, `level_requested`, `level_source` (`default`, `flag`, or `config`), `fallback_reason`, `passes`, `pass_status` (`full`, `partial`, `none`, or `not-requested`), `network`, `stages`, `model`, `checks_ran`, `checks_not_run`, and `coverage` (`files_eligible`, `files_examined`, `files_not_examined`).

Stdout ends with a result line, then one JSON object: `{ "out", "eligible", "surfaces", "label" }`. `--dry-run` prints a different object and writes nothing. See [CLI](/docs/cli).

## A workspace

`evergreen-all` writes into `--runs` (default `./runs`):

| File | What it is |
| --- | --- |
| `<repo>/` | That repo's `EVERGREEN.md`, `summary.json`, and `files/`. |
| `SUMMARY.md` | Status, the workspace label, a repo table (files, new findings, resolved findings), the advisory table, and lockfiles that were not scanned. |
| `advisories.json` | Merged advisories across repos, plus `not_scanned`. |
| `.history/` | The last 12 previous `advisories.json` files, used as the next baseline. |

The first workspace run says there is no baseline, so new and resolved are not counted yet. `--plan` prints file and byte counts and does not write these files.

Next: [CI](/docs/ci)
