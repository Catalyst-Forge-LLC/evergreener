---
title: CI
description: Run mechanical checks without a model.
order: 6
---

```bash
evergreen . --level 1 --fail-on high --out "$RUNNER_TEMP/evergreen"
```

`--out` has to be outside the checkout. Pass `--level 1` explicitly in CI. A bare run is Level 2 and would fall back to Level 1 on a machine with no model, so an explicit level keeps the job the same everywhere. Level 1 needs no model. Exit code `4` means a finding met `--fail-on`, or an advisory met `--fail-on-advisory`.

Advisories are not part of `--fail-on`. A Level 1 run without `--network` says advisories were not checked. That is not a clean vulnerability result.

The GitHub Actions workflow installs with a frozen lockfile, runs `pnpm verify`, and builds this site on Node 22. It does not publish the package or ship the site.
