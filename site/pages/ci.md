---
title: CI
description: Run mechanical checks without a model.
order: 6
---

```bash
evergreen . --checks mechanical --fail-on high --out "$RUNNER_TEMP/evergreen"
```

`--out` has to be outside the checkout. Judgment stays off in this example, so no model is required. Exit code `4` means a finding met the threshold.
