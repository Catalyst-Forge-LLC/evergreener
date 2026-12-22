# Evergreener - Project Context Prompt

Evergreener is a public, local-first freshness scanner. It reports anything in a repo that has gone stale: dependencies, outdated approaches and idioms, aging data structures, EOL runtimes and CI pins, docs, agent instructions, and project facts. The check catalog is in the README under "Coverage today". [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper) looks for bugs. Do not mark this package `private: true`.

The hero flow is `evergreen ./my-repo` (Level 2, falling back to Level 1 when no model is found) or `evergreen ./my-repo --level 1`, writing `EVERGREEN.md`, `summary.json`, and `files/*.json` outside the repo, then reading them in the dashboard at `http://127.0.0.1:5215`.

## Tech Stack

- **Framework:** SvelteKit 3, Svelte 5, Vite, `adapter-node`. The dashboard binds `127.0.0.1`.
- **Language:** TypeScript in `src/`. Node ESM in `engine/*.mjs`. The CLI has no runtime dependencies.
- **Package Manager:** pnpm. Node `>=20`.
- **Styling:** IBM Plex Sans and IBM Plex Mono. No Tailwind.
- **Database/Storage:** None. Run files live under `runs/` or `fixtures/demo-runs`. The only write in a runs directory is `.evergreener-triage.json`.
- **AI/LLM:** Optional. `--endpoint` plus `--model`, or a dynamic import of `ollanet` (`scanNetwork({ lanScan: false })`, `resolveTarget`). No cloud API key.
- **Deployment:** Public npm package `evergreener` from the repository root. Version `0.2.0` is published. Git host is GitHub, `https://github.com/Catalyst-Forge-LLC/evergreener`. Docs site in `site/` via FilePress, live at `https://evergreener.dev` on Cloudflare Pages project `evergreener`. The README inside the published `0.2.0` package is older than the repository README until a later version is published. Do not publish, push, or `pnpm ship` unless the operator asks.
- **Local ports:** Lease `evergreener` is 5215. Lease `evergreener-site` is 5216. BugSweeper keeps 5213 and 5214.
- **Key Dependencies:** SvelteKit, Vite, Vitest, IBM Plex. `ollanet`, FilePress, and Wrangler are optional or site-only.

## Project Structure

```
engine/          CLI, mechanical checks, repo-facts, xFacts, advisories, public-readiness, repo tools, ollanet discovery
src/routes/      /, /findings, /sweep, and /api/*
src/lib/         snapshot loading, triage, sweep spawn
fixtures/        demo-runs and sample-src so the UI works on clone
site/            FilePress docs. pnpm ship delegates here
tests/           vitest for mechanical checks, judgment, ollanet, xFacts, advisories, public-readiness, and runs
docs/            v1 spec and the locked Phase 1 brief
```

## Data Model

| Record | Purpose | Key fields |
| --- | --- | --- |
| summary.json | One scan of one repo | surfaces scores, mechanical counts, confirmed counts, repoRoot |
| files/*.json | Per-file findings | lane, check, severity, evidence, suggested_update, verification, sha1 |
| .evergreener-triage.json | UI notes | open, refreshed, still-current, wontfix |
| SUMMARY.md | Workspace rollup from evergreen-all | Status line |

A workspace has many repos. A repo has many runs. Demo fixtures are the data the dashboard shows before the first scan.

## Key Architectural Decisions

- **DECIDED: Phase 1 — Public product.** MIT npm package from the repo root. [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper) is a separate repository. WHY: the v1 spec and the operator lock say so.
- **DECIDED: Phase 1 — Read-only and offline by default.** Never write inside the scanned repo. `--out` inside the repo is exit 2. Secret-like files are refused. Network checks require `--network`. WHY: a surprise write or a surprise HTTP call breaks the product.
- **DECIDED: Phase 1 — evergreen-all.** The workspace bin is not `sweep-all`. WHY: BugSweeper already publishes `sweep-all`.
- **DECIDED: Phase 1 — Local files, no database.** WHY: scan state is private to the machine.
- **DECIDED: Phase 1 — Optional ollanet.** Direct endpoint plus model must work with ollanet absent. WHY: mechanical CI has no model.
- **DECIDED: Phase 1 — FilePress site is not the dashboard.** WHY: the dashboard is loopback-only.
- **DECIDED: Phase 1 — Code owns the finding JSON.** Unknown check ids are dropped. Prose from the model is an error, not a finding. A confirmation with zero tool calls is downgraded to uncertain. WHY: the model fills fields. It does not invent the schema.
- **Out of v1:** `--fix`, pull requests, and a GitHub App.

## Critical Patterns for This Stack

- Validate model JSON before it becomes a finding. Include the HTTP status and a short body when an endpoint fails.
- UI timestamps use UTC ISO strings so server and client match.
- `fetch` checks `res.ok` before `json()`.
- Vite reads the LocalSlip port with `localslip get` and `strictPort`. Do not add the `localslip` package as a dependency.
- Do not publish, push, or `pnpm ship` unless the operator asks.

## Design Philosophy

- Show mechanical findings and confirmed judgment separately. Uncertain and rejected stay visible and out of the freshness penalty.
- The refresh prompt is something a person pastes into their own editor. Evergreener does not edit the target.

## Current Feature State

### Complete

- Locked plan, ledger, and host rules.
- Mechanical checks, jail, reports, `evergreen-all --plan`, and the demo dashboard.
- npm `evergreener` `0.2.0` is published. The GitHub repository is public. `https://evergreener.dev` is live.
- FilePress home and about live in `site/pages/`. Guides live in `site/docs/` and mount at `/docs` with a sidebar. Old paths such as `/cli` redirect there.

### In Progress

- Judgment calls are implemented. The Vitest suite uses a mocked model. A live local model runs Levels 2 and 3 when `--endpoint` and `--model` are set, or when ollanet discovery finds a model.
- Levels 1–4, passes, `known-advisories`, and the workspace advisory rollup are in the engine. `pnpm verify` covers them with fixtures and mocked HTTP.
- The published `0.2.0` README still describes the package as unpublished. The repository README is current.

### Not Started

- LocalHelm enrollment.
- A later npm publish that ships the current README.

## Recent Changes

### Session 1 - 2026-12-12

- Operator locked the brief and chose `evergreen-all`.
- Scaffolded the CLI, the dashboard, and the demo fixture. `pnpm verify` passed and the dashboard was checked in the browser on `127.0.0.1:5215`.
- FilePress 0.1.60 prerenders `site/pages/` and mounts the generated docs shell from `site/docs/dist` at `/docs`.

### 2026-12-22

- npm `evergreener@0.2.0` is published. The GitHub repository is public. `https://evergreener.dev` is live.
- Living notes now say the package and the site are shipped. The README inside the published `0.2.0` package is still older than the repository README.

