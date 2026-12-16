---
title: Config
description: Optional evergreener.config.json.
order: 5
---

`evergreener.config.json` in the scanned repo is read-only. `level` and `passes` set defaults. CLI flags win. Pinned files stay out of the checks. Set `public_readiness` to `true`, or to an object with `placeholders` and `private_terms`, to run the visibility check without `--going-public`.

`include_fixtures` defaults to false. Fixture directories (`fixture/`, `fixtures/`, `__fixtures__/`, `testdata/`, and `demo-runs/`) are left out of the scan, including mechanical checks and the files sent to the model. Set `include_fixtures` to `true`, or pass `--include-fixtures`, to scan them. Either one opts in. `tests/` stays in the scan either way. `closed-todo`, `verify-by`, and unexplained skips still ignore `tests/` and those fixture directories, so planted examples stay quiet. Past dates inside fixture files are reported when the directories are included.

`checks` can only narrow a run. `checks.mechanical: false` skips mechanical checks. `checks.judgment: false` skips the model. On a bare run that becomes Level 1 and is recorded as a fallback. An explicit `--level 2` or higher with judgment disabled keeps that level and skips the model. `checks.network: true` opts in to network checks. Passing `--network` on the command line stays on even if the config says false.

`surfaces` keys are pass names: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`.

`xfacts.expect` opts a repo into a missing-label notice. `xfacts.generated_max_age_days` changes how old `APP_FACTS.md` `generated.date` may be before it is stale. The default is 180. The notice is severity info and does not change the freshness score.

`model.prefer` is a list of model names or prefixes. Discovery skips embedding, rerank, vision-only, and non-chat models such as text-to-speech. It ranks a model whose capabilities include tools ahead of the others, then that list, chat or instruct names, the remote host in `model.host`, and a larger context. A candidate that rejects tool calls is skipped for the next one. `model.tool_rounds` is how many skeptic tool rounds to allow. The default is 8. The last round asks for a JSON verdict and does not offer tools. `ollanet.path`, or the `EVERGREEN_OLLANET` environment variable, selects an ollanet module or the `ollanet` command. `evergreen models` reports which method it used: `import`, `global`, `cli`, or `override`.

```json
{
  "level": 1,
  "passes": ["deps", "runtime", "docs"],
  "xfacts": { "expect": ["appfacts"], "generated_max_age_days": 180 },
  "include_fixtures": false,
  "ignore": ["docs/archive/**"],
  "pinned": [{ "path": "docs/history.md", "reason": "Intentional past tense" }],
  "model": { "host": "my-macbook:8000", "prefer": ["qwen-instruct"], "tool_rounds": 8 }
}
```
