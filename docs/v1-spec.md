# Evergreener v1 Specification

Architecture, CLI, check catalog, `ollanet` integration, and repo layout for [evergreener.dev](https://evergreener.dev)—built as an open-source sibling to `bugsweeper`.

## Overview & Sibling Alignment

- **Package:** `evergreener` (MIT, npm, Node 20+, pnpm)
- **Website:** https://evergreener.dev (FilePress on Cloudflare Pages)
- **Sibling alignment:** Mirrors `bugsweeper` CLI, SvelteKit UI, skeptic pipeline, and run artifacts
- **Local AI discovery:** Optional dynamic `ollanet` integration (`scanNetwork` + `resolveTarget`)
- **Privacy default:** Strictly read-only on target repos; zero outbound network calls unless `--network` is passed

> **Core contract:** Evergreener never writes inside a scanned repository and never makes outbound network requests by default. Findings split cleanly into verifiable mechanical checks and skeptic-verified judgment calls, so teams get high-signal refresh prompts instead of noisy auto-PRs.

## Pipeline Architecture

1. **Repo & model discovery:** `git ls-files -z` (read-only, `GIT_OPTIONAL_LOCKS=0`) + optional `ollanet` localhost/tailnet scan.
2. **Mechanical pass:** Deterministic offline checks (+ opt-in `--network` link and archived-dependency checks).
3. **Stage 1 (Judgment scan):** Numbered files + repo facts + current date -> strict JSON candidates.
4. **Stage 2 (Skeptic verification):** For candidates meeting `--min-confidence`, a tool-calling loop (`read_file`, `search_repo`, `git_log`, `git_blame`) requiring concrete evidence, downgrading contradictions, and running a harsher second-opinion pass.
5. **Artifacts & SvelteKit UI:** `EVERGREEN.md`, `summary.json`, `files/*.json`, Surface Freshness Heatmap, and Refresh Prompt Inspector.

Both `evergreen` and `bugsweep` share the same jailed `RepoTools` boundary: only git-tracked files inside the resolved repository root can be read, secret-like files (`.env*`, keys, `.npmrc`, `.netrc`) are refused, and `--out` must sit outside the scanned repo.

## CLI & Flags

```bash
# Discover available local and tailnet models via ollanet
evergreen models

# Run mechanical + local-AI judgment scan on a repo (read-only, offline by default)
evergreen ./my-repo --resume

# Run with an explicit ollanet host alias or direct endpoint
evergreen ./my-repo --host sams-macbook-pro --model Qwen4-35B-A3B-oQ4e-mtp
evergreen ./my-repo --endpoint http://127.0.0.1:8000/v1 --model qwen3-32b

# Deterministic mechanical checks only (no model required, fast in CI)
evergreen ./my-repo --checks mechanical

# Include opt-in outbound link and archived-dependency checks
evergreen ./my-repo --network

# Sweep an entire workspace with two-pass breadth-then-depth scheduling
evergreen-all --workspace ./projects --resume
```

| Flag | Default | Behavior |
| --- | --- | --- |
| `--endpoint <url>` | via `ollanet` | Direct OpenAI-compatible `/v1` base URL; overrides discovery. |
| `--host <target>` | auto | `ollanet` alias, tailnet machine name, or `host:port`. |
| `--model <name>` | via `ollanet` | Model name to run for Stage 1 and Stage 2. |
| `--checks <lane>` | `all` | `mechanical`, `judgment`, or `all`. |
| `--only-check <id>` | all enabled | Repeatable filter for specific check IDs. |
| `--network` | off | Opt-in flag enabling outbound link, badge, and archived-repo checks. |
| `--since <ref\|date>` | full repo | Limit scanning to files touched or referencing changes since a git ref or date. |
| `--out <dir>` | `./runs/<repo>` | Output directory; refused if inside the scanned repo. |
| `--resume` | off | Skip files whose stored result is `ok` with matching SHA-1. |
| `--limit <N>` | none | Cap files processed in this run. |
| `--min-confidence` | `0.65` | Hide lower-confidence judgment candidates from totals. |
| `--verify / --no-verify` | on | Toggle Stage 2 skeptic verification. |
| `--no-double-check` | off | Skip the harsher second-opinion skeptic pass. |
| `--fail-on <severity>` | off | Exit non-zero in CI if confirmed findings meet `high`, `medium`, or `low`. |
| `--dry-run` | off | Print eligible files, surfaces, and byte totals as JSON. |

The workspace bin is `evergreen-all`, not `sweep-all`, so it can be installed beside BugSweeper. Exit codes match `bugsweeper` (`0` success, `1` error, `2` usage error, `3` aborted after 5 consecutive endpoint failures, `130` on interrupt), with `4` reserved for `--fail-on` CI threshold breaches.

## v1 Check Catalog

| Check ID | Lane | What it catches | Default |
| --- | --- | --- | --- |
| `eol-runtime-ci` | Mechanical | EOL Node, Python, or Go pins, deprecated GitHub Actions, and retired CI runners. | Default on |
| `env-example-drift` | Mechanical | Keys in `.env.example` no longer read in code, or env vars read in code but undocumented. | Default on |
| `closed-todo` | Mechanical | `TODO` or `FIXME` comments referencing deleted files, removed symbols, or expired dates. | Default on |
| `stale-media` | Mechanical | README screenshots, GIFs, or social previews whose git mtime lags major UI commits. | Default on |
| `inactive-codeowners` | Mechanical | `CODEOWNERS` handles with no recent commits or broken paths in the repo. | Default on |
| `past-test-dates` | Mechanical | Skipped tests without an active note and hardcoded future dates in fixtures now in the past. | Default on |
| `temporal-copy` | Judgment | Time-anchored prose like "new in 2024", "coming soon", "currently in beta", or finished migrations. | Default on |
| `factual-drift` | Judgment | Hardcoded model IDs, pricing, browser support claims, benchmarks, or rebranded service names. | Default on |
| `docs-code-drift` | Judgment | README snippets, CLI flags, docstrings, or setup steps that no longer match the implementation. | Default on |
| `agent-context-rot` | Judgment | Stale paths, scripts, or conventions in `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, and prompts. | Default on |
| `terminology-drift` | Judgment | Retired product names, old domain vocabulary, or superseded mental models in docs and ADRs. | Default on |
| `code-fossil` | Judgment | Compatibility shims, polyfills, or legacy framework idioms superseded by the repo's target runtime. | Default on |
| `governance-drift` | Judgment | Outdated `SECURITY.md` version tables, issue templates, and stale `package.json` metadata. | Default on |
| `dead-links` | Opt-in network | 404 URLs, broken README badges, and docs links redirecting to generic landing pages. | Opt-in (`--network`) |
| `archived-deps` | Opt-in network | Dependencies whose upstream repository is archived, deprecated, or unmaintained. | Opt-in (`--network`) |

Stage 1 receives lightweight repo context alongside each numbered file: today's date, manifest versions (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`), and recent git commit dates so the model judges staleness against real ground truth instead of guessing.

## Local AI via `ollanet`

1. **Optional dynamic import:** Load `ollanet` dynamically (matching `anticonfab` and `filepress`) so the core CLI stays zero-dependency when `--endpoint` and `--model` are supplied directly.
2. **Private-by-default discovery:** When `--endpoint` is omitted, call `scanNetwork({ lanScan: false })` to inspect localhost, configured hosts, and Tailscale peers. Never send repo content to an unapproved LAN host.
3. **Target resolution:** Resolve `--host` aliases or machine names with `resolveTarget`, preferring `self` first and then configured tailnet hosts. Expose the same list in `evergreen models` and the UI sweep picker.
4. **Direct OpenAI-compatible tool loop:** Route Ollama hosts through `<endpoint>/v1/chat/completions` and OpenAI-compatible servers (oMLX, vLLM, LM Studio) through `/chat/completions`, enabling full `tools`/`tool_calls` support for Stage 2 skeptic verification.

## Configuration & Run Outputs

Optional read-only repo config (`evergreener.config.json`):

```json
{
  "checks": {
    "mechanical": true,
    "judgment": true,
    "network": false
  },
  "ignore": [
    "docs/archive/**",
    "CHANGELOG.md"
  ],
  "surfaces": {
    "agentContext": ["AGENTS.md", "CLAUDE.md", ".cursorrules"],
    "docs": ["README.md", "docs/**/*.md", "site/pages/**/*.md"]
  },
  "pinned": [
    {
      "path": "docs/history.md",
      "reason": "Historical release narrative; intentional past-tense references"
    }
  ],
  "model": {
    "host": "sams-macbook-pro",
    "name": "Qwen4-35B-A3B-oQ4e-mtp"
  }
}
```

| Artifact | Location | Purpose |
| --- | --- | --- |
| `EVERGREEN.md` | `runs/<repo>/` | Human report split into Mechanical (verifiable), Confirmed judgment, Uncertain, and Rejected. |
| `summary.json` | `runs/<repo>/` | Counts by lane and severity plus per-surface freshness scores (code, docs, agent context, CI). |
| `files/*.json` | `runs/<repo>/files/` | Per-file findings (`kind`, `check`, `category`, `surface`, `age_days`, `evidence`, `suggested_update`, `verification`). |
| `.evergreener-triage.json` | `runs/` | UI triage states (`open`, `refreshed`, `still-current`, `wontfix`) and notes, kept outside the repo. |
| `SUMMARY.md` | `runs/` | Workspace-wide morning dashboard from `evergreen-all` showing freshness across all repos. |

Inline freshness annotations such as `<!-- evergreen: verify-by 2027-06 -->` are honored by the mechanical pass so teams can explicitly mark volatile facts, pricing, or temporary workarounds to resurface on schedule.

## Repo Layout, UI & FilePress Site

```text
evergreener/
├── engine/
│   ├── evergreen.mjs        # Zero-dep CLI: mechanical + stage 1 + stage 2 skeptic
│   ├── evergreen-all.mjs    # Multi-repo two-pass scheduler + PID lock (`evergreen-all`)
│   ├── mechanical.mjs       # Deterministic offline checks (+ opt-in network checks)
│   ├── repo-tools.mjs       # Jailed git ls-files, read_file, search_repo, git_log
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
├── fixtures/demo-runs/      # Seeded runs so the UI works immediately on clone
├── tests/                   # Vitest suite (jail, parsers, mechanical checks, reports)
├── LICENSE                  # MIT
└── package.json             # pnpm, Node 20+, bin: evergreen, evergreen-all
```

### v1 Scope vs. Deferred

- **In v1 — UI:** SvelteKit 3 + Svelte 5 dashboard on a dedicated LocalSlip port mirroring `bugsweeper` routes (`/`, `/findings`, `/sweep`), adding a Surface Freshness Heatmap, lane/surface/age filters, an `ollanet` host/model picker, and a one-click Copy Refresh Prompt action.
- **In v1 — Docs:** FilePress site at `site/` for `evergreener.dev`, matching `ollanet`'s `filepress.config.ts` and `wrangler.jsonc` setup for Cloudflare Pages with guides for install, CLI, checks, `ollanet` setup, config, and CI.
- **In v1 — Packaging:** Public MIT npm package with zero hardcoded workspace defaults; `sweep-all` reads workspace and model settings from flags, `evergreener.config.json`, or `ollanet` discovery.
- **Post-v1 — Deferred:** Automatic fix PRs and hosted GitHub App. Keep v1 strictly read-only and local-first; revisit optional `--fix` patch generation after real-world signal quality is proven.
