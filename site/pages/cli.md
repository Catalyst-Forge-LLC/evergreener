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

The engine still accepts the old `--checks` flag and rejects `--level` until the flag change lands in code; `--checks` is being removed, not aliased.

`--out` must sit outside the scanned repo. `--network` turns on link and archived-dependency checks. `--resume` skips files whose stored result is ok and whose SHA-1 still matches.

Exit `0` is success, `1` is an error, `2` is usage, `3` is five endpoint failures in a row, `4` is a `--fail-on` breach, and `130` is an interrupt.

