---
title: CLI
description: evergreen and evergreen-all flags.
order: 2
---

```bash
evergreen ./my-repo
evergreen ./my-repo --level 1 --out ../runs/my-repo
evergreen ./my-repo --level 3 --endpoint http://127.0.0.1:8000/v1 --model qwen3-32b
evergreen ./my-repo --level 2 --pass deps,runtime,docs
evergreen models
evergreen-all --workspace ./projects --level 1 --resume
```

`--level` sets depth and cost: 1 offline checks, 2 targeted local-model judgment, 3 full audit, 4 cross-file architecture. `--pass` picks what to examine: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`. A bare run is Level 2. With no model found it falls back to Level 1, prints a warning, exits `0`, and records the fallback in the run label. An explicit `--level 2` or higher with no model exits `1`.

`--out` must sit outside the scanned repo. Fixture directories (`fixture/`, `fixtures/`, `__fixtures__/`, `testdata/`, and `demo-runs/`) are left out of mechanical checks and the judgment file list. `--include-fixtures` puts them back. `tests/` stays in the scan. `evergreen-all` forwards the flag. `"include_fixtures": true` in `evergreener.config.json` does the same thing without the flag. `--network` turns on link, registry, and OSV advisory checks. A Level 1 run that uses it is labeled `Level 1 (mechanical), network on`, so the label does not call the run offline. `--resume` skips a file only when the stored result is ok, the SHA-1 matches, and the stored level and passes cover this run. `--fail-on-advisory high` is separate from `--fail-on` and needs `--network`. `--going-public` runs the offline `public-readiness` check. Add `--history` to scan past revisions for machine paths and private hostnames. `--network` with `--going-public` asks GitHub whether same-org links are public. `--tool-rounds` sets the skeptic's tool limit. The default is 8, and the last round asks for JSON with no tools. `evergreen models` prints `import`, `global`, `cli`, or `override`.

Exit `0` is success, `1` is an error, `2` is usage, `3` is five endpoint failures in a row, `4` is a `--fail-on` breach, and `130` is an interrupt.

