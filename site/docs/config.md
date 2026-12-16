---
title: Config
description: "evergreener.config.json fields and the environment variables the engine reads."
---

`evergreener.config.json` sits in the scanned repo and is read-only. The CLI wins over the file. A missing file means the defaults.

```json
{
  "level": 2,
  "passes": ["deps", "runtime", "docs", "agents"],
  "include_fixtures": false,
  "ignore": ["docs/archive/**", "CHANGELOG.md"],
  "pinned": [{ "path": "docs/history.md", "reason": "Intentional past tense" }],
  "checks": { "mechanical": true, "judgment": true, "network": false },
  "surfaces": {
    "agents": ["AGENTS.md", "CLAUDE.md", ".cursor/**"],
    "docs": ["README.md", "docs/**/*.md"],
    "runtime": [".github/workflows/**"]
  },
  "model": {
    "host": "studio:8000",
    "name": "local-instruct",
    "prefer": ["qwen-instruct", "local-instruct"],
    "tool_rounds": 8
  },
  "ollanet": { "path": "" },
  "xfacts": { "expect": ["appfacts"], "generated_max_age_days": 180 },
  "public_readiness": {
    "placeholders": ["/Users/username/", "/home/username/"],
    "private_terms": ["internal-codename"]
  }
}
```

## Top level

| Key | What it does |
| --- | --- |
| `level` | `1`–`4` or `offline`, `targeted`, `audit`, `architecture`. Overridden by `--level`. |
| `passes` | The same eight pass names as `--pass`. |
| `include_fixtures` | `true` scans fixture directories. `--include-fixtures` does the same. Either one opts in. Default false. |
| `ignore` | Globs. Matching tracked files are left out. |
| `pinned` | `{ "path", "reason" }`. Those paths stay out of the checks. |
| `ollanet.path` | Module path or `ollanet` command. `EVERGREEN_OLLANET` wins over this. |

## checks

`checks` can only narrow a run. It does not raise the level.

| Key | What it does |
| --- | --- |
| `mechanical` | `false` skips mechanical checks. |
| `judgment` | `false` skips the model. A bare run then becomes Level 1 and records that fallback. An explicit `--level 2` or higher keeps that level and skips the model. |
| `network` | `true` opts in, the same as `--network`. A CLI `--network` stays on even when this is `false`. |

## surfaces

Keys are pass names: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`. Each value is a list of paths or globs (`**` crosses directories, `*` stays in one). The first match wins, in this order: `agents`, `media`, `governance`, `deps`, `data`, `runtime`, `docs`, `code`. Anything unmatched uses the built-in heuristic (agent files, images, CODEOWNERS, manifests, schemas, CI, Markdown, then code).

A legacy `agentContext` list is read as `agents`. A legacy `ci` list is read as `runtime`, except CODEOWNERS paths (governance) and manifests (deps).

```json
{
  "surfaces": {
    "docs": ["README.md", "docs/**/*.md", "site/pages/**/*.md"],
    "agents": ["AGENTS.md", ".cursor/**"],
    "deps": ["package.json", "pnpm-lock.yaml"]
  }
}
```

## model

The engine reads four model keys. Two names people look for are flags, not config.

| Key | Read? | What it does |
| --- | --- | --- |
| `model.prefer` | yes | Names or prefixes, tried in order, before the general ranking. |
| `model.name` | yes | Fallback model name when ranking returns nothing and a host is already known. Same role as `--model` for that fallback. |
| `model.host` | yes | Machine, alias, or `host:port`. `--host` wins. |
| `model.tool_rounds` | yes | Skeptic rounds. Default 8. `--tool-rounds` wins. The last round asks for JSON and offers no tools. |
| `model.endpoint` | no | Not a config key. Pass `--endpoint`. |
| `model.model` | no | Not a config key. Pass `--model`, or set `model.name`. |

Ranking, the tool-call probe, and Windows discovery are in [ollanet](/docs/ollanet).

## public_readiness

`true` turns the check on with empty lists. An object turns it on unless `enabled` is `false`.

| Key | What it does |
| --- | --- |
| `placeholders` | Strings treated as stand-ins, so `/Users/username/` is not a finding. |
| `private_terms` | Strings of at least 3 characters. A hit is a visibility finding. |

This does not scan for secrets. `--going-public` is the same switch on the CLI. `--history` requires one of them.

## xfacts

| Key | What it does |
| --- | --- |
| `expect` | Include `"appfacts"` to notice a missing `APP_FACTS.md`. That notice is severity info and does not change the freshness score. |
| `generated_max_age_days` | How old `APP_FACTS.md` `generated.date` may be. Default 180. |

## Environment variables

| Variable | What it does |
| --- | --- |
| `EVERGREEN_OLLANET` | Path to an ollanet module or the `ollanet` command. Wins over `ollanet.path`. |
| `EVERGREEN_SKIP_OLLANET` | Set to `1` to skip discovery. `--endpoint` and `--model` together still work. A bare run with no model falls back to Level 1. The test suite sets this. |
| `EVERGREEN_OSV_BASE` | Override the OSV API base. Tests set this so CI does not call the public API. Not a user flag. |
| `EVERGREEN_OSV_TIMEOUT_MS` | Per-request OSV timeout. Default 30000. |
| `EVERGREEN_OSV_RETRIES` | How many of the built-in retry delays to keep. |
| `EVERGREEN_EOL_BASE` | Override the endoflife.date base used when `--network` refreshes runtime tables. Tests set this. Not a user flag. |

The OSV cache is `<parent of --out>/.cache/osv`, or the user cache directory when that path would land inside the scanned repo (`~/Library/Caches/evergreener` on macOS, `%LOCALAPPDATA%\evergreener\cache` on Windows, `$XDG_CACHE_HOME/evergreener` or `~/.cache/evergreener` elsewhere). `--no-cache` disables it.

Next: [CLI](/docs/cli) · [Output](/docs/output)
