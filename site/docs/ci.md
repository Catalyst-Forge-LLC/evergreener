---
title: CI
description: "Run mechanical checks in CI without a model, and fail on a severity you choose."
---

```bash
evergreen . --level 1 --fail-on high --out "$RUNNER_TEMP/evergreen"
```

`--out` has to be outside the checkout. `$RUNNER_TEMP` is outside it on GitHub-hosted runners. Pass `--level 1` explicitly. A bare run is Level 2 and would fall back to Level 1 on a machine with no model, so an explicit level keeps the job the same everywhere. Level 1 needs no model.

Exit code `4` means a finding met `--fail-on`, or an advisory met `--fail-on-advisory`. Advisories are not part of `--fail-on`. A Level 1 run without `--network` says advisories were not checked. That is not a clean vulnerability result. `--fail-on-advisory` needs `--network` and the `deps` pass.

The other codes are in the [CLI reference](/docs/cli). `2` is usage, including an `--out` path inside the repo.

This repository's own GitHub Actions workflow installs with a frozen lockfile, runs `pnpm verify`, and builds this site on Node 22. It does not publish the package or ship the site.

Next: [Output](/docs/output) · [Install](/docs/install)
