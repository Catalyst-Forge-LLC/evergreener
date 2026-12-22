# Evergreener v1 Specification

Architecture, CLI, check catalog, `ollanet` integration, and repo layout for [evergreener.dev](https://evergreener.dev)—built as an open-source sibling to `bugsweeper`.

## Overview & Sibling Alignment

- **Package:** `evergreener` (MIT, npm, Node 20+, pnpm)
- **Website:** https://evergreener.dev (FilePress on Cloudflare Pages)
- **Sibling alignment:** Mirrors `bugsweeper` CLI, SvelteKit UI, skeptic pipeline, and run artifacts
- **Local AI discovery:** Optional dynamic `ollanet` integration (`scanNetwork` + `resolveTarget`)
- **Privacy default:** Strictly read-only on target repos; zero outbound network calls unless `--network` is passed
- **Scope:** Anything in a repo that has gone stale: dependencies, outdated approaches and idioms, data structures, runtimes and CI, docs, facts, agent files. Not bugs.
- **Run model:** Two independent controls. `--level` sets depth and cost (1 offline, 2 targeted, 3 audit, 4 architecture). `--pass` sets what is examined (`deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`). See Run Model.

> **Core contract:** Evergreener never writes inside a scanned repository and never makes outbound network requests by default. Findings split cleanly into verifiable mechanical checks and skeptic-verified judgment calls, so teams get high-signal refresh prompts instead of noisy auto-PRs.

## Status

This document is the plan plus a record of what exists. The engine is on `main` at version 0.2.0. npm `evergreener@0.2.0` is published, and `https://evergreener.dev` is live. The README inside that npm package is older than the repository README.

**Built:**
- The engine: `evergreen` and `evergreen-all`, mechanical checks, opt-in network checks, `known-advisories` (OSV, lockfiles, cache, workspace rollup), the jailed repo tools, and the optional ollanet bridge.
- The run model: `--level` 1–4, `--pass`, the run record (`level`, `level_requested`, `level_source`, `fallback_reason`, `passes`, null scores for unexamined passes). `--checks` is removed. The default is Level 2, with the specified fallback to Level 1 when no model is found.
- Repo-facts, file triage, `--untouched-for`, Level 3 second opinion, and Level 4 `outdated-approach` / `aging-data-model`. Tests use mocked HTTP and a mocked model. They do not call live OSV or a live model.
- Judgment Levels 2 and 3 have been run against a local model (`--endpoint` and `--model`, or ollanet when discovery finds one). Level 4 is covered by the mocked endpoint.
- xFacts label checks, offline at Level 1: `xfacts-label-drift` and `featurefacts-drift`. Level 2 may also judge `APP_FACTS.md` prose (`xfacts-prose`). A missing `APP_FACTS.md` is reported only when `xfacts.expect` includes `appfacts`, and that finding is severity `info` (it does not change the freshness score).
- Run artifacts (`EVERGREEN.md`, `summary.json`, `files/*.json`, workspace `advisories.json`) and the read-only SvelteKit dashboard (pass heatmap, including "not examined", plus an advisories column).
- A Vitest suite and the FilePress site in `site/`. Guides are Markdown under `site/docs/` and mount at `/docs`. Home and about stay in `site/pages/`. The site is live at `https://evergreener.dev`. Package version is `0.2.0`.

**Shipped:**
- **npm.** `evergreener@0.2.0` is published. The repository is [Catalyst-Forge-LLC/evergreener](https://github.com/Catalyst-Forge-LLC/evergreener). The README in that package is older than this repository.
- **evergreener.dev.** The Pages project `evergreener` serves the docs site. A later `pnpm ship` waits for an explicit request.

**Not built:**
- **LocalHelm enrollment** waits for a release request.

**Choices where the engine and an example in this spec differ:**
- **`checks` in config narrows a run. It does not raise the level.** `checks.mechanical: false` skips mechanical checks. `checks.judgment: false` skips Stage 1, the skeptic, the second opinion, and Stage 3. A defaulted Level 2 with judgment disabled runs as Level 1, records `fallback_reason: "config checks.judgment is false"`, and exits 0. An explicit level of 2 or higher with judgment disabled keeps that level, skips the model, and exits 0. `checks.network: true` opts in like `--network`. A CLI `--network` is not turned off by `checks.network: false`.
- **Pass status follows the rule in Run Model, not the sample JSON.** A check that needs a higher level or `--network` makes its pass `partial`. A Level 2 run with network off therefore marks `docs` partial (`dead-links`, `terminology-drift`). The sample object that marks `docs` full is illustrative.
- **`--limit` at Level 2+ caps the model file list after ranking.** Mechanical checks still see every selected file, so a limit cannot hide an end-of-life pin.
- **Fixture directories are out of the scan unless asked for.** Paths under `fixture/`, `fixtures/`, `__fixtures__/`, `testdata/`, or `demo-runs/` are skipped by mechanical checks and by file eligibility, including the judgment list. `--include-fixtures` or config `include_fixtures: true` puts them back. `tests/` stays in the scan. `closed-todo`, `verify-by`, and unexplained skips still ignore `tests/` and those fixture directories.
- **`--untouched-for` filters the file set at every level,** including Level 1.
- **`--resume` refreshes advisory rows** on a covered lockfile, because OSV data can change without the lockfile changing. Model and mechanical results stay cached when the SHA-1, level, and passes already cover the request.
- **Level 2 advisory reachability** is an import-string search (`reachability`: `imported`, `not seen in tracked source`, or `not traced`) plus the lockfile importers. It does not build a full module graph, and it never removes a finding.
- **`outdated-deps`** covers npm, PyPI, and crates.io. A package is outdated when it is at least one major behind, or the latest npm publish is 18 months old or older.
- **`archived-deps`** drops the 15-package cap, reads PyPI inactive classifiers, and asks GitHub whether the repository is archived. A GitHub 403 or 429 stops further archive lookups for that run.
- Yarn direct dependencies are tagged from `package.json`; other Yarn packages are `unknown`. `go.sum` entries are `runtime`. `Gemfile.lock` entries are `unknown`.
- Tests may set `EVERGREEN_OSV_BASE` (and `EVERGREEN_EOL_BASE`) so CI never calls the public APIs. Those variables are not user flags.

**Operating details:**
- **Ports:** the dashboard binds `127.0.0.1:5215` (LocalSlip lease `evergreener`, with `5215` as the fallback and `strictPort`). The docs site uses lease `evergreener-site` on `5216`. BugSweeper keeps `5213` and `5214`.
- **Output location:** `--out` (and `--runs` for `evergreen-all`) must sit outside the scanned repo. `evergreen` refuses an inside path with exit `2`. Without `--out`, `evergreen` writes to `./runs/<repo>` under the current directory.
- **Project folders:** `docs/` holds this spec and the locked Phase 1 brief. `appledger/` is the project record. `.forgetrail/` holds the agent guardrails and hooks.
- **Workspace command:** `evergreen-all`, not `sweep-all`, because BugSweeper already ships `sweep-all`. This is a locked decision.
- **Spec versus code:** where the Implemented tables below and the engine differ, the engine is the truth for today and this document is the target.

## Pipeline Architecture

Stages are cumulative across levels (see Run Model below). Discovery and the mechanical pass run at every level.

1. **Repo & model discovery:** `git ls-files -z` (read-only, `GIT_OPTIONAL_LOCKS=0`) + optional `ollanet` localhost/tailnet scan. A model is resolved only when the level needs one.
2. **Mechanical pass (Level 1):** Deterministic offline checks (+ opt-in `--network` link, registry, `known-advisories` against OSV, and an EOL-data refresh). `public-readiness` is also Level 1, and it runs only with `--going-public` or config `public_readiness`.
3. **Stage 1 (Judgment scan, Level 2+):** Numbered files + repo-facts block + current date -> strict JSON candidates. Level 2 reads a ranked high-staleness file set; Level 3 reads every eligible file.
4. **Stage 2 (Skeptic verification, Level 2+):** For candidates meeting `--min-confidence`, a tool-calling loop (`read_file`, `search_repo`, `git_log`, `git_blame`) requiring concrete evidence and downgrading contradictions. From Level 3, every confirmation also gets a harsher second-opinion pass.
5. **Stage 3 (Architecture, Level 4):** Cross-file reasoning over Level 3 findings and the repo-facts block, for outdated approaches and aging data structures.
6. **Artifacts & SvelteKit UI:** `EVERGREEN.md`, `summary.json`, `files/*.json`, Pass Freshness Heatmap, and Refresh Prompt Inspector. Every artifact records the level and passes that ran.

Both `evergreen` and `bugsweep` share the same jailed `RepoTools` boundary: only git-tracked files inside the resolved repository root can be read, secret-like files (`.env*`, keys, `.npmrc`, `.netrc`) are refused, and `--out` must sit outside the scanned repo.

**Status today:** `--level` and `--pass` are in the engine. `--checks` is rejected. A bare run is Level 2 and falls back to Level 1 when no model is found. Level 4 runs after the Level 3 file pass, in the same `--out`, when that level is requested.

## Run Model: Levels and Passes

Two controls, independent of each other and of `--network`:

- **Level** sets how deep and how expensive a run is.
- **Pass** sets what the run looks at.

A report is only meaningful together with the level and passes that produced it. When a run falls back from its default level, the run record and label say so. "Clean at Level 1" means "the offline checks found nothing", not "nothing is stale". The run record (below) makes that impossible to miss.

**Status legend used in this document:** *implemented* is in the engine today. *Planned* is specified here and not built.

### Levels (depth and cost)

Levels are cumulative: `--level 3` does the work of Levels 1 and 2 as well (resume-aware, so finished work is not repeated).

| Level | Name | What runs | Model calls | Typical cost | Fit |
| --- | --- | --- | --- | --- | --- |
| **1** | `offline` | All mechanical checks. Offline unless `--network` is passed. | None | Seconds | Every commit, CI gate, pre-commit |
| **2** | `targeted` | Stage 1 over a ranked high-staleness file set (manifests, CI and Dockerfiles, tool configs, README and top-level docs, agent files, schema and migration files, governance files), with a repo-facts block sent on every call. Candidates go through the skeptic. No second opinion by default. | Tens | Minutes | Default. Nightly, before a release |
| **3** | `audit` | Stage 1 over every eligible file. Every candidate goes through the skeptic, and every confirmation through the second opinion. | Hundreds to thousands | Hours | Overnight, quarterly sweep |
| **4** | `architecture` | Stage 3: cross-file reasoning over the repo-facts block and Level 3 findings. It looks for outdated approaches and data structures, for example hand-rolling what the runtime now ships, or a schema pattern that predates the current ORM. | Few, large | Slowest | Occasional, before a major upgrade |

Rules:

- `--level` accepts `1` to `4` or the name (`offline`, `targeted`, `audit`, `architecture`).
- Level 4 requires Level 3 results in `--out`. If none exist, it runs Level 3 first.
- A level never enables outbound network calls. `--network` is the only switch for that. The model endpoint is separate: judgment levels call only the endpoint you configured or ollanet resolved, and never send repo content to an unapproved host.
- Level 2 needs the skeptic because only verified judgment findings count toward totals and scores. `--no-verify` leaves findings listed as unverified and uncounted, as it does today.
- **Default: `--level 2`.** A bare `evergreen ./repo` runs Level 2. It calls only the local model endpoint, never the network.

### Default level and fallback

- The level counts as *defaulted* when neither `--level` nor the config `level` key sets it. Only a defaulted level falls back.
- If flags, config, and ollanet discovery yield no usable model, a defaulted Level 2 falls back to Level 1, **prints a loud warning to stderr**, and **exits 0**. The warning reads: `warning: no model found; ran Level 1 only (offline checks). Pass --endpoint and --model, install ollanet, or pass --level 1 to silence this.`
- The fallback is recorded in the run record (`level_requested: 2`, `level: 1`, `level_source: "default"`, `fallback_reason: "no model found"`) and in the run label: `Level 1 (fell back from 2: no model found)`. A fallback run is never presented as a Level 2 result.
- An explicit `--level 2`, `3`, or `4` (or a config `level`) with no model does **not** fall back. It exits 1 with the same guidance, because an explicit request should not quietly become something weaker.
- **CI must pass `--level 1` explicitly**, so the job behaves the same on every machine whether or not a model is reachable. All CI examples in the docs do.

### Repo-facts block (Level 2+)

Built offline from tracked files and sent with every Stage 1 call so the model judges against ground truth instead of guessing:

- Today's date and the file's last commit date.
- Declared runtimes: `package.json` `engines`, `.nvmrc`, `.node-version`, `.python-version`, `.ruby-version`, `.tool-versions`, Dockerfile `FROM`, `requires-python`, the `go` directive, and `rust-version` from `pyproject.toml` or `Cargo.toml`.
- Direct dependency names and declared versions from `package.json`, `requirements*.txt`, and `go.mod`.
- Framework majors inferred from those dependencies. At Level 4, resolved versions from npm lockfiles (`package-lock.json` and `npm-shrinkwrap.json`).

### Passes (surfaces)

A pass is a set of checks plus the files it owns. `--pass deps,docs` runs only those; the default is all. Every tracked file belongs to exactly one pass, assigned by classification (overridable with `surfaces` in `evergreener.config.json`). Checks that cut across files (`closed-todo`, `verify-by`) take the pass of the file they hit.

| Pass | Covers | Levels with work | Status |
| --- | --- | --- | --- |
| `deps` | Manifests and lockfiles: abandoned, superseded, or far-behind packages, polyfills the declared runtime makes unnecessary, and (with `--network`) installed versions with known advisories | 1 (offline tables; with `--network` registry and advisory data), 2 (advisory reachability), 3, 4 | Planned. Only `archived-deps` exists, and it needs `--network` |
| `runtime` | Runtimes, CI actions and runners, Dockerfiles, legacy tool configs, `.env.example` | 1, 2 | Implemented in part (Node only) |
| `code` | Idioms, shims, polyfills in source, workarounds for fixed upstream bugs, stale TODOs, skipped tests | 1, 3, 4 | Implemented in part |
| `data` | Schemas, migrations, models, serialization formats | 3, 4 | Planned |
| `docs` | README, guides, comments, examples, time-anchored copy, drifted facts, links | 1, 2, 3 | Implemented |
| `agents` | `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.cursor/`, prompts | 1, 2, 3 | Implemented in part |
| `media` | Screenshots, GIFs, social previews | 1 | Implemented in part (README Markdown images) |
| `governance` | `CODEOWNERS`, `SECURITY.md`, issue and PR templates, package metadata | 1, 2, 3 | Implemented in part |

A pass reports one of: `full` (every check in the pass can run at this level), `partial` (some checks need a higher level or `--network`), `none` (no work at this level), or `not-requested`. A `none` pass is never scored as 100.

**Surface migration (planned):** the engine today has four surfaces: `code`, `docs`, `agentContext`, `ci`. They become passes as follows. `agentContext` becomes `agents`. `ci` splits into `runtime` (CI, Dockerfiles, tool configs), `deps` (manifests), and `governance` (CODEOWNERS). `code` and `docs` keep their names; README media moves to `media`. The `surfaces` config keys and the dashboard filters change to match.

### Run record

Every run writes what it did and, as important, what it did not do. Proposed `summary.json` fields (planned, in addition to the existing counts):

```json
{
  "run": {
    "level": 2,
    "level_requested": 2,
    "level_source": "default",
    "fallback_reason": null,
    "level_name": "targeted",
    "passes": ["deps", "runtime", "code", "data", "docs", "agents", "media", "governance"],
    "pass_status": { "deps": "partial", "runtime": "full", "code": "partial", "data": "none", "docs": "full", "agents": "full", "media": "full", "governance": "full" },
    "network": false,
    "stages": { "mechanical": true, "stage1": true, "verify": true, "second_opinion": false, "architecture": false },
    "model": "qwen3-32b",
    "engine_version": "0.2.0",
    "checks_ran": ["eol-runtime-ci", "env-example-drift", "temporal-copy"],
    "checks_not_run": [
      { "id": "code-fossil", "reason": "needs level 3" },
      { "id": "dead-links", "reason": "--network not passed" }
    ],
    "coverage": { "files_eligible": 212, "files_examined": 18, "files_not_examined": 194 },
    "label": "Level 2 (targeted), network off. Not examined: data. Partial: deps, code."
  },
  "advisories": { "checked": false, "reason": "--network not passed" },
  "surfaces": { "deps": 100, "runtime": 90, "code": 96, "data": null, "docs": 62, "agents": 100, "media": 100, "governance": 100 }
}
```

- The `advisories` block (see Known advisories) is written today: `checked`, the reason when it is `false`, counts by advisory severity and by scope, and the lockfiles read. Advisory findings never enter `surfaces`. `public-readiness` uses the same split: its own `public_readiness` block, its own report section, and no freshness penalty.
- `surfaces` becomes per-pass freshness. A pass with status `none` or `not-requested` is `null`, and the heatmap draws it as "not examined". Today an unexamined surface scores 100.
- On a fallback run, `level` is the level that ran (`1`), `level_requested` is `2`, `level_source` is `"default"`, and `fallback_reason` is `"no model found"`. The label then reads `Level 1 (fell back from 2: no model found), network off. Not examined: judgment checks (needs a model), data.`
- `run.label` is the one-line honest summary. It is also the second line of `EVERGREEN.md` and the header of the dashboard run view.
- Each `files/*.json` record gains `level`, `passes`, and the engine version. `--resume` skips a file only when its stored result is `ok`, the SHA-1 matches, and the stored level and passes cover the requested ones. A Level 1 result never satisfies a Level 2 resume.
- A clean run prints a result line such as: `No findings at Level 1. 7 of 16 checks ran. Advisories not checked (--network not passed). Not examined: judgment checks (needs Level 2), data pass.` A clean result without `--network` never reads as "no known vulnerabilities".

### Sequencing

All four steps are in the engine. The notes under Status record the places where an example in this file and the implementation differ.

1. `--level`, `--pass`, the run record, and `null` scores for unexamined passes. No new checks. Level 1 and a Level 3 equivalent already exist.
2. Repo-facts block, file-selection triage, `--untouched-for`, and Level 2.
3. `deps` checks: `superseded-deps`, `unneeded-polyfill`, the `archived-deps` extension, `outdated-deps`, `known-advisories` (lockfile reading, the separate `advisories` block, the OSV cache, `not_scanned` reporting), the workspace advisory rollup with new and resolved tracking, and broader EOL data.
4. `dependency-drift`, advisory reachability (Level 2, after `known-advisories`), `outdated-approach`, `aging-data-model` (cross-file), and Level 4.

## CLI & Flags

```bash
# Discover available local and tailnet models via ollanet
evergreen models

# Bare run: Level 2. Falls back to Level 1 with a loud warning if no model is found
evergreen ./my-repo

# Level 1: offline mechanical checks, no model. Use this in CI
evergreen ./my-repo --level 1

# Level 2 explicitly: targeted local-AI judgment over the files where staleness concentrates
evergreen ./my-repo --level 2 --resume

# Level 3: full audit, every file, skeptic plus second opinion (overnight)
evergreen ./my-repo --level 3 --host my-macbook --model local-instruct

# Level 4: cross-file architecture pass (outdated approaches, aging data structures)
evergreen ./my-repo --level 4 --endpoint http://127.0.0.1:8000/v1 --model qwen3-32b

# Name the passes you care about
evergreen ./my-repo --level 2 --pass deps,runtime,docs

# Include opt-in outbound link, registry, and advisory checks (at any level)
evergreen ./my-repo --level 1 --network

# Known advisories across a workspace, offline-safe elsewhere
evergreen-all --workspace ./projects --level 1 --pass deps --network

# Sweep an entire workspace (planned: Level 1 across every repo first, then deeper)
evergreen-all --workspace ./projects --level 3 --resume

# CI gate: explicit Level 1, so it behaves the same on every machine
evergreen . --level 1 --fail-on high --out "$RUNNER_TEMP/evergreen"
```

Flags below are in the engine unless a row still says Planned. `--checks` is not accepted.

| Flag | Default | Status | Behavior |
| --- | --- | --- | --- |
| `--level <1-4\|name>` | `2` | Implemented | Depth and cost. Cumulative. A defaulted level falls back to 1 when no model is found; an explicit level does not. See Run Model. |
| `--pass <a,b,...>` | all | Implemented | Restrict the run to named passes: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`. Unknown names exit 2. |
| `--only-check <id>` | all enabled | Implemented | Repeatable. Stays. It intersects with level and pass. An id that cannot run at the chosen level or pass is exit 2 with the level it needs, never a silent no-op. |
| `--network` | off | Implemented | Opt-in outbound link, npm registry, and OSV advisory checks, plus an endoflife.date refresh. Independent of `--level`. A deeper level never turns it on. `public-readiness` uses it only to ask GitHub whether a same-org repository is public. |
| `--endpoint <url>` | via `ollanet` | Implemented | Direct OpenAI-compatible `/v1` base URL; overrides discovery. Used at Level 2+. |
| `--host <target>` | auto | Implemented | `ollanet` alias, tailnet machine name, or `host:port`. Used at Level 2+. |
| `--model <name>` | via `ollanet` | Implemented | Model for Stage 1, Stage 2, and Stage 3. |
| `--verify / --no-verify` | on | Implemented | Toggle the skeptic. Applies at Level 2+. `--no-verify` lists findings as unverified and does not count them. |
| `--no-double-check` | off | Implemented | Skip the second opinion. Applies at Level 3+. |
| `--double-check` | off | Implemented | Turn the second opinion on at Level 2. Level 3 and 4 run it unless `--no-double-check` is set. |
| `--since <ref\|date>` | full repo | Implemented | Limit scanning to files touched since a git ref or date. |
| `--untouched-for <N>d` | off | Implemented | The opposite selector: only files with no commit in N days. It filters every level. A file with no commit date counts as untouched. |
| `--out <dir>` | `./runs/<repo>` | Implemented | Output directory; refused if inside the scanned repo. |
| `--resume` | off | Implemented | Skip files whose stored result is `ok`, whose SHA-1 matches, and whose stored level and passes cover the request. A Level 1 result does not satisfy Level 2. Advisory rows on a skipped lockfile are still refreshed. |
| `--limit <N>` | none | Implemented | Cap files processed. Planned: at Level 2+ the cap applies after priority ranking, not path order. |
| `--min-confidence` | `0.65` | Implemented | Hide lower-confidence judgment candidates from totals. |
| `--fail-on <severity>` | off | Implemented | Exit 4 in CI if confirmed findings meet `high`, `medium`, or `low`. It counts only what ran, so CI passes `--level 1` explicitly. It does not count advisories. `public-readiness` info findings do not meet the threshold. |
| `--going-public` | off | Implemented | Run `public-readiness`. Also enabled by config `public_readiness: true` (or an object). Offline at Level 1. Does not turn on `--network`. |
| `--include-fixtures` | off | Implemented | Scan fixture directories (`fixture/`, `fixtures/`, `__fixtures__/`, `testdata/`, `demo-runs/`) in mechanical checks and in the judgment file list. Also enabled by config `include_fixtures: true`. `tests/` is scanned either way. `evergreen-all` forwards the flag. |
| `--history` | off | Implemented | With `public-readiness`, scan past revisions (`git log -p`, read-only) for absolute paths and private hostnames. A hit stays in history until that history is rewritten. |
| `--fail-on-advisory <severity>` | off | Implemented | Exit 4 if a `known-advisories` finding meets `low`, `moderate`, `high`, or `critical`. `--fail-on` never counts advisories. Counts every current advisory at or above the severity, new or not. Needs `--network` and the `deps` pass. |
| `--baseline <dir>` | previous run in the same runs dir | Implemented | Compare against a different previous run: a runs directory (`evergreen-all`), a run directory (`evergreen`), or an `advisories.json`. Never modifies it. |
| `--no-cache` | off | Implemented | Neither read nor write the OSV cache. |
| `--cache-ttl <duration>` | `24h` | Implemented | How old an OSV cache entry may be (`6h`, `24h`, `7d`) before it is refetched. |
| `--timeout <ms>` | `120000` | Implemented | Per-request timeout for model calls. Missing from earlier drafts of this table. |
| `--max-tokens <N>` | `2048` | Implemented | Completion cap per model call. Missing from earlier drafts of this table. |
| `--dry-run` | off | Implemented | Print eligible files, pass counts, byte totals, the judgment file list, and `estimated_model_calls` as JSON. It does not resolve a model and does not fall back. |

`evergreen models` prints the discovered servers and models as JSON and exits 1 when none are available. `evergreen-all` takes `--workspace <dir>` (required), `--runs <dir>` (default `./runs`), `--resume`, `--plan` (print per-repo file and byte counts, then stop), and passes any other flag through to `evergreen`. It also takes `--baseline` and writes the advisory rollup (see Known advisories). `--going-public`, `--history`, and `--include-fixtures` pass through to each repo.

The workspace bin is `evergreen-all`, not `sweep-all`, so it can be installed beside BugSweeper. It passes `--level` and `--pass` through, and follows the same default and fallback rules as `evergreen` (a bare run is Level 2, falling back to Level 1 without a model). Exit codes match `bugsweeper` (`0` success, `1` error, `2` usage error, `3` aborted after 5 consecutive endpoint failures, `130` on interrupt), with `4` reserved for `--fail-on` and `--fail-on-advisory`. `2` also covers an unknown level or pass, or an `--only-check` id that cannot run under the chosen level and pass. Exit `0` is also the result of a defaulted-level fallback to Level 1; an explicit level with no model is exit `1`.

## v1 Check Catalog

Each check has one owning pass and a level. A check runs when the run's level is at or above its level and its pass is selected. **Network** checks also need `--network`. Cross-file checks marked *by file* take the pass of the file they hit.

The Level column is how the engine selects the check: it runs when the run level is at or above that level and the pass is selected.

### Implemented

| Check ID | Lane | Pass | Level | What it catches today |
| --- | --- | --- | --- | --- |
| `eol-runtime-ci` | Mechanical | `runtime` | 1 | EOL Node in `engines.node` (plain version pins, not ranges) and workflow `node-version`; `actions/checkout` and `actions/setup-node` below v4; the `ubuntu-20.04` runner. Node only; the EOL table is hardcoded and stops at Node 22. |
| `env-example-drift` | Mechanical | `runtime` | 1 | Keys in `.env.example` no longer read in code, or env vars read in code but undocumented. |
| `closed-todo` | Mechanical | `code` (by file) | 1 | `TODO` or `FIXME` comments with a passed date or a backticked path that is no longer tracked. A filename such as `TODO.md` is not a comment. `tests/` and fixture directories are skipped. |
| `stale-media` | Mechanical | `media` | 1 | README Markdown images last committed 180 or more days before the newest code. |
| `inactive-codeowners` | Mechanical | `governance` | 1 | `CODEOWNERS` paths that are missing or untouched for a year. Handles are not checked. |
| `past-test-dates` | Mechanical | `code` | 1 | Skipped tests with no reason outside `tests/` and fixture directories. Past dates in fixture files are checked when `--include-fixtures` or `include_fixtures` includes those directories. |
| `verify-by` | Mechanical | by file | 1 | `<!-- evergreen: verify-by 2027-06 -->` annotations that have come due. `tests/` and fixture directories are skipped. |
| `xfacts-label-drift` | Mechanical | `docs` | 1 | `APP_FACTS.md` frontmatter versus the root manifest and workspace packages (not a nested `site/` or `docs/` package), LICENSE, and `generated.date`. A missing file is an info finding only when `xfacts.expect` includes `appfacts`. Does not recompute `inputs_fingerprint`. |
| `featurefacts-drift` | Mechanical | `docs` | 1 | `FEATURE_FACTS.md` versus `.featurefacts/manifest.json` (projection fingerprint and artifact sha256) and listed commands, bins, and routes. |
| `xfacts-prose` | Judgment | `docs` | 2 | Optional. On `APP_FACTS.md` only, whether the prose still matches the README and the repo-facts block. |
| `dead-links` | Network | `docs` | 1 + `--network` | Markdown links returning 404 or 410 (first 20 unique URLs, HEAD only). |
| `archived-deps` | Network | `deps` | 1 + `--network` | npm packages whose latest version is marked deprecated (first 15 dependencies). |
| `temporal-copy` | Judgment | `docs`, `agents` | 2 (targeted files), 3 (all) | Time-anchored prose like "new in 2024", "coming soon", "currently in beta", or finished migrations. |
| `factual-drift` | Judgment | `docs` | 2, 3 | Hardcoded model IDs, pricing, browser support claims, benchmarks, or rebranded service names. |
| `docs-code-drift` | Judgment | `docs` | 2 (README, top-level docs), 3 | README snippets, CLI flags, docstrings, or setup steps that no longer match the implementation. |
| `agent-context-rot` | Judgment | `agents` | 2, 3 | Stale paths, scripts, or conventions in `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, and prompts. |
| `terminology-drift` | Judgment | `docs` | 3 | Retired product names, old domain vocabulary, or superseded mental models in docs and ADRs. |
| `code-fossil` | Judgment | `code` | 3 | Single-file compatibility shims, polyfills, or legacy idioms superseded by the repo's target runtime. |
| `governance-drift` | Judgment | `governance` | 2, 3 | Outdated `SECURITY.md` version tables, issue templates, and stale `package.json` metadata. |
| `known-advisories` | Advisory | `deps` | 1 + `--network` | Installed versions from lockfiles with a published OSV advisory. Own severity, runtime or dev scope, kept out of the freshness score. See Known advisories. |
| `public-readiness` | Visibility | `governance` | 1, opt-in | Machine paths, tailnet and local hostnames, internal records, and a publishable package with no `files` allowlist. Public websites are ignored. Same-org GitHub links are info (`unverified`) without `--network` and do not fail `--fail-on`. With `--network`, a 200 is not a finding and a 404 (private or missing) is. Runs only with `--going-public` or config `public_readiness`. `--history` reads `git log -p` for paths and hostnames and says a history rewrite is required. Secrets are out of scope. Kept out of the freshness score. |

The judgment checks are implemented. Levels 2 and 3 have been run against a local model. The Vitest suite uses a mocked model. Each one is one id in a single generic Stage 1 prompt; none has its own rubric yet.

### Planned

| Check or capability | Lane | Pass | Level | What it adds |
| --- | --- | --- | --- | --- |
| `superseded-deps` | Mechanical | `deps` | 1 | Offline table of packages that are abandoned or replaced (for example `request`, `node-sass`), across npm, PyPI, Go, and Cargo manifests. |
| `unneeded-polyfill` | Mechanical | `deps` | 1 | Polyfill or helper packages the declared runtime already ships (for example a fetch shim when `engines.node` is 18 or newer). |
| `outdated-deps` | Network | `deps` | 1 + `--network` | Major versions behind, and last publish older than N months. |
| `archived-deps` (extended) | Network | `deps` | 1 + `--network` | Remove the 15-dependency cap. Add PyPI, Go, and Cargo. Detect archived upstream repos, not only npm's flag. |
| `eol-runtime-ci` (extended) | Mechanical, Network | `runtime` | 1 | Node 24 and later, Python, Go, Ruby, PHP. Evaluate range pins like `>=20`. Optional refresh from endoflife.date behind `--network`, with the static table as the offline fallback. |
| `legacy-tool-config` | Mechanical | `runtime` | 1 | Configs in retired formats: for example `.travis.yml`, `tslint.json`, `.eslintrc*` where flat config is the norm. |
| `agent-dead-refs` | Mechanical | `agents` | 1 | Paths and package scripts named in agent files that no longer exist. A cheap offline subset of `agent-context-rot`. Not from the first audit; proposed here. |
| `dependency-drift` | Judgment | `deps` | 2 (manifests, with repo facts), 3 | A dependency the repo's own code or runtime has overtaken: declared but unused, duplicated by a runtime built-in, or pinned far below what the code's idioms assume. |
| `outdated-approach` | Judgment | `code` | 4 | Cross-file: hand-rolled code the runtime or framework now ships, legacy framework patterns mixed into a newer codebase, workarounds for upstream bugs that were fixed. Complements `code-fossil`, which stays single-file. |
| `aging-data-model` | Judgment | `data` | 3 (per schema file), 4 (cross-file) | Schemas, migrations, models, and serialization formats that predate the current ORM, framework, or runtime conventions. |
| Repo-facts block | Infrastructure | all | 2+ | Manifest and runtime versions sent with every Stage 1 call. |
| File-selection triage | Infrastructure | all | 2 (priority ranking), 3 (eligibility filters) | Skip binaries, generated and oversized files, and fixture directories unless `--include-fixtures` or `include_fixtures` is set. Lockfiles are skipped for the model passes (Stage 1 to 3) but always read by the `deps` pass; they are never sent to a model. Rank manifests, CI, agent files, schemas, and migrations first. `--limit` takes the top N, not the first N by path. |
| `--untouched-for <N>d` | Infrastructure | all | 2+ | Select files nobody has changed in N days. |
| `deps` and `data` passes | Infrastructure | n/a | all | New surfaces in `summary.json`, the heatmap, and the findings filters. |
| `--level`, `--pass`, run record | Infrastructure | n/a | all | The run model itself. |

### Known advisories

`known-advisories` asks whether the version a repo actually installs has a published security advisory. A dependency with a known exploit is stale in the most literal sense, and the check is shaped like `archived-deps`: deterministic, no model, seconds, usable in CI, and only with `--network`. Evergreener reports advisories. It is not a security tool (see Non-goals).

- **Where it runs:** `deps` pass, Level 1, `--network` only. Example: `evergreen-all --level 1 --pass deps --network`.
- **Source:** OSV's public API, called directly with the built-in `fetch`. It does not shell out to `osv-scanner`, so the engine stays dependency-free. Only ecosystem, package name, and version leave the machine; no repo content is sent.
- **Lockfiles:** the `deps` pass reads lockfiles to get installed versions: `pnpm-lock.yaml`, `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, and where they apply `Cargo.lock`, `go.sum`, `poetry.lock`, `uv.lock`, `Pipfile.lock`, `Gemfile.lock`, `composer.lock`. npm-family lockfiles come first. Lockfiles are skipped by the model passes and never sent to a model. Paths under `node_modules/` and any `ignore` glob are skipped. Without a lockfile, only exact pins in the manifest are checked and the finding says the version is declared, not installed.
- **Separate scoring:** each finding has an advisory severity (`critical`, `high`, `moderate`, `low`, `unknown`) taken from the advisory or its CVSS score, not from Evergreener's `high`, `medium`, `low` scale. Advisory findings use their own lane (`advisory`), are **excluded from the freshness score and the heatmap**, and appear in their own `advisories` block in `summary.json`, their own section of `EVERGREEN.md`, and their own dashboard panel.
- **Runtime versus dev:** each finding carries `scope`: `runtime` (reachable from production dependencies in the lockfile graph), `dev` (only through dev dependencies), or `unknown`. This is the lockfile-graph equivalent of `pnpm why --prod`.
- **Level 2 reachability (planned):** for `runtime` findings, trace the path from a direct production dependency, as `pnpm why --prod` does, and check with the repo tools whether shipped code imports the package. The result is a `reachability` field. It adds context and never removes a finding.
- **Network honesty:** a run without `--network` says plainly that advisories were **not checked**: a line on stderr (`advisories: NOT CHECKED (--network not passed). A clean result does not mean there are no known vulnerabilities.`), a line at the top of `EVERGREEN.md`, and `advisories.checked: false` with a reason in the run record. The same applies when OSV is unreachable (`checked: false`), or when part of the work could not be done: an unsupported lockfile format, or rate limiting that outlasted the retries (`checked: "partial"`, with the unscanned lockfiles listed in `not_scanned`). A clean run is never presented as "safe".
- **CI:** advisories do not affect `--fail-on`. `--fail-on-advisory <severity>` exits 4 when any current advisory meets the severity, whether or not it is new.

#### What the scan can see

Evergreener stays read-only and limited to git-tracked files. For advisories that means:

- **Gitignored or uncommitted lockfiles are skipped.** They are found by name only, with git's own listing (`git ls-files --others --exclude-standard`, with and without `--ignored`, filtered by lockfile-name pathspecs). Their contents are never read. Each is listed in `not_scanned` with the reason `untracked: gitignored` or `untracked: not committed`, and the report says so.
- **Folders that are not git repos are outside `evergreen-all`'s discovery.** It currently looks at the workspace and its immediate children that contain `.git`. Planned: it also makes a bounded, names-only walk (depth 4, skipping `node_modules`, `.git`, `runs`, and dot-directories) and lists any lockfile it finds in a non-repo folder as `not_scanned` with the reason `not a git repository`. A git repository below the discovery depth is listed as `git repository below discovery depth`. These entries go in the workspace-level `advisories.json` and `SUMMARY.md`.
- **No opt-in to scan them.** To cover such a folder, make it a git repo and commit the lockfile. If Sam later wants an opt-in (for example `--include-untracked-lockfiles`), it would be a deliberate exception to the tracked-files rule and is not proposed here.
- **Monorepos:** every tracked lockfile in a repo is scanned and its findings are attributed to its path (for example `apps/web/package-lock.json`). When one root lockfile covers a workspace (pnpm workspaces, npm or yarn workspaces), its importers are read from the lockfile and findings are attributed to the importer paths (`apps/web`, `packages/ui`), not double-counted. A package installed for several importers is one finding with an `importers` list, and its scope is the worst across them (`runtime` beats `dev`). Per-repo counts are by unique advisory key; `lockfiles` and `importers` show where each one lives.

#### OSV call volume and cache

- **One query per unique package version.** Queries are de-duplicated by `(ecosystem, name, version)` across every lockfile in the run, then sent to `POST /v1/querybatch` in chunks of up to 1000, following page tokens. The batch returns advisory IDs only.
- **Details once per advisory ID.** `GET /v1/vulns/<id>` supplies severity, CVSS, aliases, and fixed versions. It is fetched once per ID per run and shared across repos: `evergreen-all` runs repos in sequence and gives every child the same cache directory.
- **Disk cache outside every scanned repo.** Default location: `<runs>/.cache/osv/` for `evergreen-all` and `--out` runs, otherwise the user cache directory (`$XDG_CACHE_HOME/evergreener`, `%LOCALAPPDATA%\evergreener\cache`, `~/Library/Caches/evergreener`). A path inside the scanned repo is refused and falls back to the user cache directory. Entries hold only public OSV data keyed by package version or advisory ID, are written atomically, and expire after 24 hours by default. This is a second write location besides the run files, and like them it is never inside a scanned repo.
- **Flags:** `--no-cache` neither reads nor writes the cache. `--cache-ttl <duration>` (for example `6h`, `24h`, `7d`; default `24h`) sets how old an entry may be before it is refetched.
- **Polite by default:** 4 concurrent requests, a 30-second timeout per request, and exponential backoff (1s, 2s, 4s, up to 5 retries) on 429 and 5xx, honoring `Retry-After`. If retries run out, the affected lockfiles go to `not_scanned` with the reason `OSV rate limited` and the run is `checked: "partial"`.
- **Counted in the run record:** unique packages queried, batches, detail requests, retries, 429s, query time, and cache hits and misses for queries and for details. At about 200 lockfiles that is a handful of batches plus one detail request per distinct advisory, not thousands of calls, and a repeat run within 24 hours is mostly cache hits.

#### Workspace rollup and changes since the last run

`evergreen-all` writes the advisory rollup in two places, both leading with what changed:

- **`<runs>/advisories.json`** (machine-readable) and an **Advisories section of `SUMMARY.md`** (human).
- **Merged by `ecosystem|package|installed_version|advisory_id`** across all repos, so one `undici` advisory in 77 repos is one row. Each row lists the affected repos with their lockfiles and importers, the advisory severity and CVSS, the worst scope across repos (`runtime` beats `dev`, which beats `unknown`), the union of fixed versions, `repo_count`, and a `change` of `new` or `unchanged`. Rows sort new first, then by severity, then runtime before dev, then by `repo_count`.
- **New and resolved.** Before rescanning anything, `evergreen-all` reads the previous run in the same runs directory (its `advisories.json`) as the baseline, then records `new`, `resolved`, and `unchanged` keyed by the merged key. Resolved rows are listed too, with the repos where they were fixed. A row that persists but whose repo list shrank carries `repos_resolved`. A repo that was not scanned this time (missing, errored, or its lockfile now in `not_scanned`) is **not** treated as resolved; its rows are reported as `not compared`.
- **First run, no baseline.** `baseline` is `null`, `new`, `resolved`, and `unchanged` are `null` (not zero), and both the rollup and the label say `First run: no baseline, nothing to compare`. Every advisory is listed as current. The run becomes the baseline for the next one. A previous run that did not check advisories (`--network` off) is not a usable baseline.
- **`--baseline <dir>`** overrides the comparison: a previous runs directory (for `evergreen-all`) or run directory (for `evergreen`), or a path to an `advisories.json`. It never alters that baseline.
- **History.** Before overwriting, `evergreen-all` moves the previous `advisories.json` to `<runs>/.history/advisories-<timestamp>.json` and keeps the last 12.
- **Freshness findings too (planned, cheap).** The same comparison runs for mechanical findings, keyed by `repo|check|file|title` with line numbers left out because they shift. `SUMMARY.md` shows new and resolved counts per repo. Judgment findings are not compared at first, because their titles vary between runs.

#### Run record, checked run

Per repo, `summary.json` (the `advisories` block, shown with the `run` label; the unchecked form is in Run record above):

```json
{
  "run": {
    "level": 1,
    "level_name": "offline",
    "passes": ["deps"],
    "network": true,
    "engine_version": "0.2.0",
    "label": "Level 1 (mechanical), pass deps, network on. Advisories checked against OSV: 5 (1 high). 2 new, 2 resolved since 2026-12-14."
  },
  "advisories": {
    "checked": true,
    "source": "osv.dev",
    "queried_at": "2026-12-21T09:02:11Z",
    "lockfiles_scanned": [
      { "path": "pnpm-lock.yaml", "ecosystem": "npm", "packages": 412, "importers": ["apps/web", "apps/api", "packages/ui"] },
      { "path": "tools/legacy/package-lock.json", "ecosystem": "npm", "packages": 88, "importers": ["."] }
    ],
    "not_scanned": [
      { "path": "apps/docs/pnpm-lock.yaml", "reason": "untracked: gitignored" },
      { "path": "scratch/yarn.lock", "reason": "untracked: not committed" }
    ],
    "counts": {
      "total": 5,
      "by_severity": { "critical": 0, "high": 1, "moderate": 3, "low": 1, "unknown": 0 },
      "by_scope": { "runtime": 1, "dev": 4, "unknown": 0 }
    },
    "changes": { "baseline": "2026-12-14T09:01:40Z", "new": 2, "resolved": 2, "unchanged": 3 },
    "osv": {
      "packages_queried": 412,
      "batches": 1,
      "detail_requests": 2,
      "retries": 0,
      "rate_limited": 0,
      "query_ms": 910
    },
    "cache": {
      "enabled": true,
      "ttl_seconds": 86400,
      "query": { "hits": 380, "misses": 32 },
      "detail": { "hits": 3, "misses": 2 }
    }
  }
}
```

One finding as it appears in `files/<lockfile>.json`:

```json
{
  "lane": "advisory",
  "check": "known-advisories",
  "file": "pnpm-lock.yaml",
  "lockfile": "pnpm-lock.yaml",
  "importers": ["apps/web", "apps/api"],
  "advisory_id": "GHSA-xxxx-xxxx-xxxx",
  "aliases": ["CVE-2026-00000"],
  "ecosystem": "npm",
  "package": "undici",
  "installed_version": "6.19.0",
  "fixed_in": ["6.21.1"],
  "scope": "runtime",
  "advisory_severity": "high",
  "cvss": 7.5,
  "url": "https://osv.dev/vulnerability/GHSA-xxxx-xxxx-xxxx",
  "key": "npm|undici|6.19.0|GHSA-xxxx-xxxx-xxxx",
  "change": "new"
}
```

The workspace-level `<runs>/advisories.json` (one merged row shown):

```json
{
  "run": { "level": 1, "network": true, "repos_scanned": 77, "label": "Advisories checked. 14 merged advisories across 77 repos. 3 new, 5 resolved since 2026-12-14." },
  "changes": { "baseline": "2026-12-14T09:01:40Z", "new": 3, "resolved": 5, "unchanged": 11 },
  "not_scanned": [
    { "path": "scratch/old-app/package-lock.json", "reason": "not a git repository" },
    { "path": "deep/vendor/tool/package-lock.json", "reason": "git repository below discovery depth" }
  ],
  "advisories": [
    {
      "key": "npm|undici|6.19.0|GHSA-xxxx-xxxx-xxxx",
      "change": "new",
      "ecosystem": "npm",
      "package": "undici",
      "installed_version": "6.19.0",
      "advisory_id": "GHSA-xxxx-xxxx-xxxx",
      "aliases": ["CVE-2026-00000"],
      "advisory_severity": "high",
      "scope_worst": "runtime",
      "fixed_in": ["6.21.1"],
      "repo_count": 77,
      "repos": [
        { "repo": "grove", "lockfiles": ["pnpm-lock.yaml"], "importers": ["apps/web"], "scope": "runtime" },
        { "repo": "atlas", "lockfiles": ["package-lock.json"], "importers": ["."], "scope": "dev" }
      ]
    }
  ]
}
```

### Repo facts

Stage 1 receives today's date, declared runtimes, direct dependency versions, and the file's last commit date, built offline from the tracked manifests. See Run Model, Repo-facts block.

## Local AI via `ollanet`

1. **Optional dynamic import:** Load `ollanet` dynamically (matching `anticonfab` and `filepress`) so the core CLI stays zero-dependency when `--endpoint` and `--model` are supplied directly.
2. **Private-by-default discovery:** When `--endpoint` is omitted, call `scanNetwork({ lanScan: false })` to inspect localhost, configured hosts, and Tailscale peers. Never send repo content to an unapproved LAN host.
3. **Target resolution:** Resolve `--host` aliases or machine names with `resolveTarget`, preferring `self` first and then configured tailnet hosts. Expose the same list in `evergreen models` and the UI sweep picker.
4. **Direct OpenAI-compatible tool loop:** Route Ollama hosts through `<endpoint>/v1/chat/completions` and OpenAI-compatible servers (oMLX, vLLM, LM Studio) through `/chat/completions`, enabling full `tools`/`tool_calls` support for Stage 2 skeptic verification.

## Configuration & Run Outputs

Optional read-only repo config (`evergreener.config.json`). `level` and `passes` set defaults; the CLI flags win. `include_fixtures: true` scans fixture directories, the same opt-in as `--include-fixtures`. `checks` can only narrow the run (see Status, "Choices"). `surfaces` keys are the pass names. A legacy `agentContext` key is read as `agents`. A legacy `ci` key is read as `runtime`, except CODEOWNERS paths (governance) and manifests (deps).

```json
{
  "level": 2,
  "passes": ["deps", "runtime", "docs", "agents"],
  "checks": {
    "mechanical": true,
    "judgment": true,
    "network": false
  },
  "include_fixtures": false,
  "ignore": [
    "docs/archive/**",
    "CHANGELOG.md"
  ],
  "surfaces": {
    "agents": ["AGENTS.md", "CLAUDE.md", ".cursorrules"],
    "docs": ["README.md", "docs/**/*.md", "site/pages/**/*.md"]
  },
  "pinned": [
    {
      "path": "docs/history.md",
      "reason": "Historical release narrative; intentional past-tense references"
    }
  ],
  "model": {
    "host": "my-macbook",
    "name": "local-instruct"
  },
  "public_readiness": {
    "placeholders": ["/Users/username/", "/home/username/"],
    "private_terms": ["my-macbook"]
  }
}
```

| Artifact | Location | Purpose |
| --- | --- | --- |
| `EVERGREEN.md` | `runs/<repo>/` | Human report. Opens with the run label (level, passes, network, model, what was not examined), then Mechanical (verifiable), Confirmed judgment, Uncertain, and Rejected. A separate Advisories section says what was found, or that advisories were not checked. A Public readiness section says the check is out of scope for secrets (use gitleaks or trufflehog) and lists visibility findings when `--going-public` or `public_readiness` was set. |
| `summary.json` | `runs/<repo>/` | `repo`, `repoRoot`, `generated_at`, `model`, `eligible`, `scanned_ok`, `errored`, `pending`, counts by lane and severity (`mechanical`, `confirmed`, `uncertain`, `rejected`, `unverified`), per-pass `surfaces` (`null` when a pass was not examined), the `run` record, and an `advisories` block (`checked`, reason, counts by advisory severity and by runtime or dev scope). Advisory findings never enter `surfaces`. `public_readiness` is a separate block (`checked`, counts, unverified repos, and the secrets note) and does not enter `surfaces` either. |
| `files/*.json` | `runs/<repo>/files/` | One record per scanned file: `file`, `sha1`, `status` (`ok` or `error`), `surface`, and `findings`. Each finding has `lane`, `check`, `severity`, `confidence`, `file`, `lines`, `title`, `surface`, `age_days`, `evidence`, `suggested_update`, and, for judgment findings, `verification`. Planned: `level`, `passes`, and engine version per file, used by `--resume`. |
| `.evergreener-triage.json` | `runs/` | UI triage states (`open`, `refreshed`, `still-current`, `wontfix`) and notes, kept outside the repo. |
| `SUMMARY.md` | `runs/` | Workspace rollup from `evergreen-all`: a status line and a repo and file-count table today. Planned: leads with new and resolved since the last run, then per-repo freshness scores, the run label, and an Advisories section. |
| `advisories.json` | `runs/` | Workspace advisory rollup from `evergreen-all`, merged by ecosystem, package, installed version, and advisory ID, with new, resolved, and unchanged, and `not_scanned`. |
| `.history/` | `runs/` | The last 12 previous `advisories.json` files, used as baselines. |
| `.cache/osv/` | `runs/` or the user cache dir | Planned. OSV query and detail cache, 24-hour TTL. Outside every scanned repo. |

Inline freshness annotations such as `<!-- evergreen: verify-by 2027-06 -->` are honored by the mechanical pass so teams can explicitly mark volatile facts, pricing, or temporary workarounds to resurface on schedule.

## Repo Layout, UI & FilePress Site

```text
evergreener/
├── engine/
│   ├── evergreen.mjs        # Zero-dep CLI: mechanical + stage 1 + stage 2 skeptic
│   ├── evergreen-all.mjs    # Workspace runner (`evergreen-all`): dry-run plan, then scans smallest repo first, with a PID lock
│   ├── mechanical.mjs       # Deterministic offline checks (+ opt-in network checks)
│   ├── repo-tools.mjs       # Jailed git ls-files, read_file, search_repo, git_log, git_blame
│   └── ollanet-bridge.mjs   # Optional dynamic import of ollanet for discovery
├── src/                     # SvelteKit 3 + Svelte 5 + TypeScript local dashboard
│   ├── routes/
│   │   ├── +page.svelte         # Overview + Surface Freshness Heatmap
│   │   ├── findings/            # Filterable findings + Inspector + Copy Refresh Prompt
│   │   ├── sweep/               # Launcher with ollanet host/model picker
│   │   └── api/                 # snapshot, source, log, config, triage, sweep, models
│   └── lib/
├── site/                    # FilePress docs site for evergreener.dev (Cloudflare Pages)
│   ├── filepress.config.ts
│   ├── wrangler.jsonc
│   └── pages/               # home plus install, cli, checks, ollanet, config, ci
├── fixtures/                # demo-runs (seeded runs so the UI works on clone) and sample-src
├── tests/                   # Vitest suite (engine, mechanical checks, run loading)
├── docs/                    # v1-spec.md (this file) and the locked PHASE_1_BRIEF.md
├── appledger/               # Project record: manifest, profiles, decision/session/evidence records
├── .forgetrail/             # Agent guardrails (AGENTS.md, CLAUDE.md), hooks, raw ideas
├── .cursor/rules/           # Repo rules for coding agents
├── TODO.md, CONTEXT_PROMPT.md
├── LICENSE                  # MIT
└── package.json             # pnpm, Node 20+, bin: evergreen, evergreen-all
```

### v1 Scope vs. Deferred

- **In v1 — UI:** SvelteKit 3 + Svelte 5 dashboard on a dedicated LocalSlip port mirroring `bugsweeper` routes (`/`, `/findings`, `/sweep`), adding a Pass Freshness Heatmap that draws unexamined passes as "not examined", lane/pass/level/age filters, a run-label header on every run, an `ollanet` host/model picker, and a one-click Copy Refresh Prompt action, and a separate Advisories panel (planned) that stays out of the heatmap.
- **In v1 — Docs:** FilePress site at `site/` for `evergreener.dev`, matching `ollanet`'s `filepress.config.ts` and `wrangler.jsonc` setup for Cloudflare Pages with guides for install, CLI, checks, `ollanet` setup, config, and CI.
- **In v1 — Packaging:** Public MIT npm package with zero hardcoded workspace defaults; `evergreen-all` reads workspace and model settings from flags, `evergreener.config.json`, or `ollanet` discovery.
- **In v1 — Run model:** `--level` and `--pass` with the run record. All four levels are in the engine, including Level 4 and its checks (`outdated-approach`, `aging-data-model`). The default is Level 2 with a fallback to Level 1. `--checks` is removed, not aliased.
- **Non-goal — a full security tool:** Evergreener reports known advisories (`known-advisories`) because a dependency with a published exploit is stale. It does not try to be a security scanner: no automatic fixes or upgrade PRs, no license scanning, no secret scanning, no code-level vulnerability analysis, and no advisory data of its own beyond what OSV returns. `public-readiness` is a visibility check for a repository that is about to be public (local paths, private hostnames, same-org links, internal records, npm `files`). It does not scan for secrets. Use gitleaks or trufflehog for that.
- **Post-v1 — Deferred:** Automatic fix PRs and hosted GitHub App. Keep v1 strictly read-only and local-first; revisit optional `--fix` patch generation after real-world signal quality is proven.


