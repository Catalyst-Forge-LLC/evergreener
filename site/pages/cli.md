---
title: CLI
description: evergreen and evergreen-all flags.
order: 2
---

```bash
evergreen ./my-repo --checks mechanical --out ../runs/my-repo
evergreen ./my-repo --endpoint http://127.0.0.1:8000/v1 --model qwen3-32b
evergreen models
evergreen-all --workspace ./projects --resume
```

`--out` must sit outside the scanned repo. `--network` turns on link and archived-dependency checks. `--resume` skips files whose stored result is ok and whose SHA-1 still matches.

Exit `0` is success, `1` is an error, `2` is usage, `3` is five endpoint failures in a row, `4` is a `--fail-on` breach, and `130` is an interrupt.
