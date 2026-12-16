---
title: Config
description: Optional evergreener.config.json.
order: 5
---

`evergreener.config.json` in the scanned repo is read-only. `level` and `passes` set defaults. CLI flags win. Pinned files stay out of the checks. Set `public_readiness` to `true`, or to an object with `placeholders` and `private_terms`, to run the visibility check without `--going-public`.

`checks` can only narrow a run. `checks.mechanical: false` skips mechanical checks. `checks.judgment: false` skips the model. On a bare run that becomes Level 1 and is recorded as a fallback. An explicit `--level 2` or higher with judgment disabled keeps that level and skips the model. `checks.network: true` opts in to network checks. Passing `--network` on the command line stays on even if the config says false.

`surfaces` keys are pass names: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`.

`xfacts.expect` opts a repo into a missing-label notice. `xfacts.generated_max_age_days` changes how old `APP_FACTS.md` `generated.date` may be before it is stale. The default is 180. The notice is severity info and does not change the freshness score.

```json
{
  "level": 1,
  "passes": ["deps", "runtime", "docs"],
  "xfacts": { "expect": ["appfacts"], "generated_max_age_days": 180 },
  "ignore": ["docs/archive/**"],
  "pinned": [{ "path": "docs/history.md", "reason": "Intentional past tense" }]
}
```
