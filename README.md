# Evergreener

Evergreener finds what has gone stale in a repository. It looks for anything that was right when it was written and has since aged: a dependency that was abandoned or superseded, a polyfill or shim the runtime no longer needs, a workaround for an upstream bug fixed years ago, a legacy framework idiom, a schema or data structure the code has outgrown, a runtime or CI action past end of life, a tool config in a retired format, a README that describes last year's flags, a model ID or price that changed, an agent instruction file that points at scripts that no longer exist, a screenshot of a UI that was redesigned, a CODEOWNERS entry for a path that moved, a skipped test, a fixture date now in the past.

It is the public sibling of [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper). BugSweeper asks whether code is wrong. Evergreener asks whether something is still true, still current, and still the right approach. It shares BugSweeper's architecture: local-first, strictly read-only, run files outside the repo, and a local dashboard that only reads them. It scans one git repository or a whole workspace.

Fast mechanical checks run with zero model calls. Judgment findings come from a local model, and each one has to survive a skeptic that reads the repository and cites evidence before it counts. Outbound checks for links and package registries are off unless you pass `--network`. Evergreener never writes into the repositories under scan.

Install from npm. Node 20 or newer is required:

```bash
npm i -g evergreener
evergreen ./my-repo --level 1 --out ../runs/my-repo
```

`npm i -g evergreener` puts `evergreen` and `evergreen-all` on your PATH. The package name and the command names differ, so the no-install form is `npx -p evergreener evergreen ./my-repo --level 1`, not a bare `npx evergreener`.

To run from a clone, for development or to use the dashboard:

```bash
git clone https://github.com/Catalyst-Forge-LLC/evergreener
cd evergreener
pnpm install
pnpm evergreen -- ./my-repo --level 1 --out ../runs/my-repo
pnpm dev
```

`pnpm evergreen --` is required so pnpm does not treat `--level` as its own flag. `pnpm dev` claims LocalSlip lease `evergreener` on port **5215** and binds `127.0.0.1`. Open `http://127.0.0.1:5215`. With no `runs/` directory the dashboard loads `fixtures/demo-runs`.

`evergreen-all` walks a workspace. The name is not `sweep-all`, because BugSweeper already ships that bin.

```bash
evergreen-all --workspace ./projects --level 1 --runs ../evergreen-runs
```

`--out` and `--runs` must sit outside the scanned repo. `--network` is the only switch that allows outbound link and registry checks.

## Coverage today

Two independent controls shape a run. **Levels** set depth and cost: 1 offline (mechanical checks, no model, seconds, safe on every commit), 2 targeted (a local-model pass over manifests, CI, README, agent files, and schemas, given the repo's runtime and dependency versions), 3 audit (every file, every finding through the skeptic and a second opinion), 4 architecture (cross-file reasoning about outdated approaches and data structures). **Passes** set what is examined: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`. `--network` is separate and no level turns it on. Reports record the level and passes that ran, so "clean at Level 1" never reads as "clean".

The default is Level 2. With no model found, a bare run falls back to Level 1, prints a loud warning, exits 0, and says so in the run label. An explicit `--level 2` or higher with no model exits 1. CI should pass `--level 1` explicitly, so it behaves the same on every machine. The full contract is [docs/v1-spec.md](docs/v1-spec.md).

| Check | Level | Pass | Status |
| --- | --- | --- | --- |
| `eol-runtime-ci` | 1 | runtime | Implemented. Node ranges, Python, Go, Ruby, PHP, Docker `FROM`, `.tool-versions`, workflow pins, `checkout` and `setup-node` below v4, `ubuntu-20.04`. Optional endoflife.date refresh with `--network` |
| `env-example-drift` | 1 | runtime | Implemented |
| `legacy-tool-config` | 1 | runtime | Implemented. `.travis.yml`, `tslint.json`, `.eslintrc*`, AppVeyor, JSHint |
| `closed-todo` | 1 | by file | Implemented. Passed dates and missing paths. Skips `tests/` and fixture directories. A `TODO.md` filename is not a comment |
| `past-test-dates` | 1 | code | Implemented. Skips with no reason outside `tests/` and fixture directories. Past dates in those directories are checked when `--include-fixtures` is set |
| `stale-media` | 1 | media | Implemented. README Markdown images only |
| `inactive-codeowners` | 1 | governance | Implemented. Paths only |
| `verify-by` | 1 | by file | Implemented. `<!-- evergreen: verify-by 2027-06 -->`. Skips `tests/` and fixture directories |
| `xfacts-label-drift` | 1 | docs | Implemented. `APP_FACTS.md` versus the root manifest and workspace packages, not a nested `site/` or `docs/` package. License and `generated.date` too. Missing file is info, and only when `xfacts.expect` includes `appfacts` |
| `featurefacts-drift` | 1 | docs | Implemented. Manifest fingerprint and sha256, plus listed bins, commands, and routes |
| `xfacts-prose` | 2 | docs | Implemented. Optional judgment of `APP_FACTS.md` prose. Tests use a mocked model |
| `agent-dead-refs` | 1 | agents | Implemented. Missing paths and package scripts named in agent files |
| `superseded-deps`, `unneeded-polyfill` | 1 | deps | Implemented. Offline tables |
| `dead-links` | 1 + `--network` | docs | Implemented. Markdown, 404 and 410 only |
| `archived-deps`, `outdated-deps` | 1 + `--network` | deps | Implemented. No 15-package cap. npm, PyPI, and (for outdated) crates.io |
| `known-advisories` | 1 + `--network` | deps | Implemented. Lockfiles, OSV, separate advisory severity, runtime or dev scope. Not part of the freshness score |
| `public-readiness` | 1, opt-in | governance | Implemented. `--going-public` or config `public_readiness`. Local paths, private hostnames, internal records, npm `files`. Same-org GitHub links are info until `--network`, then only a 404 is a finding. Public sites are not flagged. Not part of the freshness score. `--history` scans past revisions. Secrets are out of scope |
| `temporal-copy`, `factual-drift`, `docs-code-drift` | 2, 3 | docs | Implemented. Tests use a mocked model |
| `agent-context-rot` | 2, 3 | agents | Implemented. Tests use a mocked model |
| `governance-drift`, `dependency-drift` | 2, 3 | governance, deps | Implemented. Tests use a mocked model |
| `terminology-drift` | 3 | docs | Implemented. Tests use a mocked model |
| `code-fossil` | 3 | code | Implemented. Single file. Tests use a mocked model |
| `aging-data-model` | 3, 4 | data | Implemented. Per file at Level 3, cross-file at Level 4 |
| `outdated-approach` | 4 | code | Implemented. Cross-file |

Every judgment call gets a repo-facts block. Level 2 ranks manifests, CI, tool configs, README, agent files, schemas, and governance ahead of the rest, and skips binaries, generated files, lockfiles, and fixture directories. `--include-fixtures`, or `"include_fixtures": true` in `evergreener.config.json`, puts `fixture/`, `fixtures/`, `__fixtures__/`, `testdata/`, and `demo-runs/` back into the mechanical checks and the judgment file list. `tests/` stays in the scan either way. `--untouched-for 180d` keeps files with no commit in that many days. Treat a clean report as "nothing found by the checks that ran", not as "nothing is stale". A run without `--network` says advisories were not checked.

The git host is GitHub: [Catalyst-Forge-LLC/evergreener](https://github.com/Catalyst-Forge-LLC/evergreener). Version `0.2.0` is on npm. The docs site is live at [evergreener.dev](https://evergreener.dev). `pnpm ship` delegates to `site/`. The README inside the published `0.2.0` package is older than this file until a later version is published.

## Part of the Catalyst Forge toolkit

Evergreener is one of the local tools on the [Catalyst Forge shelf](https://catalystforge.com/tools/).

- [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper) asks whether code is wrong. Evergreener asks whether something is still current. They share the read-only local scan.
- [ollanet](https://ollanet.dev/) finds models on the machines you choose. A bare Evergreener run is Level 2 and discovers ollanet automatically when a model is needed.
- [FilePress](https://getfilepress.com/) turns the Markdown in `site/` into the docs site.
- [LocalSlip](https://localslip.dev/) keeps the dashboard on port 5215 and the docs site on 5216.
- [LocalHelm](https://localhelm.dev/) is the local board for running and shipping a project. Evergreener's publishable package is the repository root.
- [xFacts](https://xfacts.dev/) is the label suite. Evergreener compares [AppFacts](https://appfacts.dev/) and [FeatureFacts](https://featurefacts.dev/) with the repo when those files are present.

## Verify

```bash
pnpm verify
```

That runs the type check and the Vitest suite.


