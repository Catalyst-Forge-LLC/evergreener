---
title: Checks
description: "Mechanical, judgment, and opt-in network checks, by level and pass."
---

Evergreener finds anything in a repo that has gone stale. Two controls shape a run. **Level** sets depth and cost. **Pass** sets what is examined. `--network` is a third switch, and no level turns it on.

Levels: 1 is offline mechanical checks. 2 adds a local-model pass over the files where staleness concentrates, with a repo-facts block on every call. 3 audits every eligible file and puts every confirmation through a second opinion. 4 reasons across files about outdated approaches and aging data structures.

Passes: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`.

Fixture directories (`fixture/`, `fixtures/`, `__fixtures__/`, `testdata/`, and `demo-runs/`) stay out of mechanical checks and the judgment file list unless you pass `--include-fixtures` or set `include_fixtures` in config. `tests/` stays in the scan either way. `closed-todo`, `verify-by`, and unexplained skips still ignore `tests/` and those fixture directories.

## Level 1

With no model, Level 1 covers end-of-life runtimes and CI pins (Node ranges plus Python, Go, Ruby, and PHP), `.env.example` drift, retired tool configs, passed TODO dates, stale README media, broken CODEOWNERS paths, skipped tests, past fixture dates when fixtures are included, `<!-- evergreen: verify-by 2027-06 -->` annotations, superseded dependencies, polyfills the declared runtime already ships, and missing paths in agent files.

With `--network`, Level 1 also checks dead links, deprecated or archived dependencies, packages a major version or 18 months behind, and known advisories from OSV. Advisory findings have their own severity and do not change the freshness score. A run without `--network` says advisories were not checked.

Level 1 also reads xFacts labels when they are tracked. `xfacts-label-drift` compares `APP_FACTS.md` frontmatter with the package version, `key_dependencies`, license, and `generated.date`. It does not recompute `inputs_fingerprint`. A missing `APP_FACTS.md` is an info note only when `xfacts.expect` includes `appfacts`. `featurefacts-drift` compares `FEATURE_FACTS.md` with `.featurefacts/manifest.json` and checks listed bins, commands, and routes. At Level 2, `xfacts-prose` can ask the model whether the `APP_FACTS.md` prose still matches the README.

## Level 2 and above

Judgment checks cover time-anchored copy, factual drift, docs that disagree with the code, stale agent instructions, dependency drift, retired terminology, single-file code fossils, and governance drift. Level 3 and 4 add aging data models. Level 4 adds cross-file outdated approaches. Those checks are implemented. Run them against a local model you trust. The tests in this repository use a mocked model. How a model is chosen is in [ollanet](/docs/ollanet).

## Public readiness

`public-readiness` is off unless you pass `--going-public` or set `public_readiness` in config. It looks for machine paths, private hostnames, internal records, and a publishable `package.json` with no `files` allowlist. A public website is not a finding. A same-org GitHub link is an info note until you pass `--network`. With `--network`, only a 404 (private or missing) is a finding. It does not scan for secrets. Use gitleaks or trufflehog for that. Findings stay out of the freshness score. Info notes do not fail the run.

Treat a clean report as "nothing found by the checks that ran." The [run label](/docs/output) says which passes were partial or not examined.

Next: [CLI](/docs/cli) · [Config](/docs/config)
