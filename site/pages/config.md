---
title: Config
description: Optional evergreener.config.json.
order: 5
---

`evergreener.config.json` in the scanned repo is read-only. Use it for ignore globs, surface paths, pinned files, and a model hint. Pinned files stay out of the checks.

```json
{
  "ignore": ["docs/archive/**"],
  "pinned": [{ "path": "docs/history.md", "reason": "Intentional past tense" }]
}
```
