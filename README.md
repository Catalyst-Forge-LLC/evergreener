# Evergreener

Evergreener finds what has gone stale in a repository. It is not a bug finder. It looks for anything that was right when it was written and has since aged: a dependency that was abandoned or superseded, a polyfill or shim the runtime no longer needs, a workaround for an upstream bug fixed years ago, a legacy framework idiom, a schema or data structure the code has outgrown, a runtime or CI action past end of life, a tool config in a retired format, a README that describes last year's flags, a model ID or price that changed, an agent instruction file that points at scripts that no longer exist, a screenshot of a UI that was redesigned, a CODEOWNERS entry for a path that moved, a skipped test, a fixture date now in the past.

It is the public sibling of [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper). BugSweeper asks whether code is wrong. Evergreener asks whether something is still true, still current, and still the right approach. It shares BugSweeper's architecture: local-first, strictly read-only, run files outside the repo, and a local dashboard that only reads them. It scans one git repository or a whole workspace.

Fast mechanical checks run with zero model calls. Judgment findings come from a local model, and each one has to survive a skeptic that reads the repository and cites evidence before it counts. Outbound checks for links and package registries are off unless you pass `--network`. Evergreener never writes into the repositories under scan.

```bash
pnpm install
pnpm evergreen -- ./my-repo --level 1 --out ../runs/my-repo
pnpm dev
```

`pnpm dev` claims LocalSlip lease `evergreener` on port **5215** and binds `127.0.0.1`. Open `http://127.0.0.1:5215`. With no `runs/` directory the dashboard loads `fixtures/demo-runs`.

`evergreen-all` walks a workspace. The name is not `sweep-all`, because BugSweeper already ships that bin.

```bash
pnpm evergreen-all -- --workspace ./projects --level 1 --runs ../evergreen-runs
```

`--out` and `--runs` must sit outside the scanned repo. `--network` is the only switch that allows outbound link and registry checks.

## Coverage today

Two independent controls shape a run. **Levels** set depth and cost: 1 offline (mechanical checks, no model, seconds, safe on every commit), 2 targeted (a local-model pass over manifests, CI, README, agent files, and schemas, given the repo's runtime and dependency versions), 3 audit (every file, every finding through the skeptic and a second opinion), 4 architecture (cross-file reasoning about outdated approaches and data structures). **Passes** set what is examined: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`. `--network` is separate and no level turns it on. Reports will record the level and passes that ran, so "clean at Level 1" never reads as "clean".

`--level` and `--pass` are specified in [docs/v1-spec.md](docs/v1-spec.md) and are not built yet: until they land, the engine still takes the old `--checks mechanical|judgment|all` flag (being removed, not aliased) and rejects `--level`, so the `--level` commands in these docs will not run yet.

The default is Level 2. With no model found, a bare run falls back to Level 1, prints a loud warning, exits 0, and says so in the run label. An explicit `--level 2` or higher with no model exits 1. CI should pass `--level 1` explicitly, so it behaves the same on every machine.

| Check | Level | Pass | Status |
| --- | --- | --- | --- |
| `eol-runtime-ci` | 1 | runtime | Implemented. Node only: `engines.node` plain pins, workflow `node-version`, `checkout` and `setup-node` below v4, `ubuntu-20.04` |
| `env-example-drift` | 1 | runtime | Implemented |
| `closed-todo` | 1 | code | Implemented. Passed dates and missing paths |
| `past-test-dates` | 1 | code | Implemented. Skips with no reason, past fixture dates |
| `stale-media` | 1 | media | Implemented. README Markdown images only |
| `inactive-codeowners` | 1 | governance | Implemented. Paths only |
| `verify-by` | 1 | by file | Implemented. `<!-- evergreen: verify-by 2027-06 -->` |
| `dead-links` | 1 + `--network` | docs | Implemented. Markdown, 404 and 410 only |
| `archived-deps` | 1 + `--network` | deps | Implemented. npm deprecation flag, first 15 dependencies |
| `temporal-copy`, `factual-drift`, `docs-code-drift` | 2, 3 | docs | Implemented, never run against a live model |
| `agent-context-rot` | 2, 3 | agents | Implemented, never run against a live model |
| `governance-drift` | 2, 3 | governance | Implemented, never run against a live model |
| `terminology-drift` | 3 | docs | Implemented, never run against a live model |
| `code-fossil` | 3 | code | Implemented, never run against a live model. Single file |
| `superseded-deps`, `unneeded-polyfill`, `outdated-deps` | 1 (`--network` for versions) | deps | Planned |
| `legacy-tool-config`, broader EOL data | 1 | runtime | Planned. Other runtimes, range pins, retired config formats |
| `dependency-drift` | 2, 3 | deps | Planned |
| `aging-data-model` | 3, 4 | data | Planned |
| `outdated-approach` | 4 | code | Planned |

Also planned: a repo-facts block sent with every judgment call, file triage that skips binaries and lockfiles and ranks manifests and CI first, and an `--untouched-for` selector. Treat a clean report as "nothing found by the checks that ran", not as "nothing is stale".

The git host is GitHub: [Catalyst-Forge-LLC/evergreener](https://github.com/Catalyst-Forge-LLC/evergreener). That repository is not created yet. The docs site lives in `site/` for `https://evergreener.dev`. `pnpm ship` delegates to that site. Do not ship until the Pages project exists.

## Verify

```bash
pnpm verify
```

That runs the type check and the Vitest suite.


