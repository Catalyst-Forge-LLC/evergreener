---
title: CLI
description: "Every flag on evergreen and evergreen-all, the dry-run JSON, the default output path, and exit codes."
---

```bash
evergreen ./my-repo
evergreen ./my-repo --level 1 --out ../runs/my-repo
evergreen ./my-repo --level 2 --pass deps,runtime,docs
evergreen models
evergreen-all --workspace ./projects --level 1 --runs ../evergreen-runs
```

From a clone, prefix those with `pnpm evergreen --` or `pnpm evergreen-all --` so pnpm does not swallow the flags. See [Install](/docs/install).

A bare `evergreen` run is Level 2. With no model found it falls back to Level 1, prints a warning, exits 0, and records the fallback in the [run label](/docs/output). An explicit `--level 2` or higher with no model exits 1. `--level` accepts `1`–`4` or `offline`, `targeted`, `audit`, `architecture`.

`evergreen models` prints discovered servers as JSON (`available`, `method`, `servers`) and exits 1 when none are available. An optional repo argument reads `ollanet.path` from that repo. It does not scan the repo.

## evergreen

The positional argument is the git checkout to scan.

| Flag | Default | Behavior |
| --- | --- | --- |
| `--level` | `2` | Depth. A defaulted level falls back to 1 when no model is found. An explicit level does not. |
| `--pass` | all eight | Comma-separated: `deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`. An unknown name exits 2. |
| `--endpoint` | discovery | OpenAI-compatible base URL. Trailing slashes are stripped. With `--model`, discovery is skipped. |
| `--host` | auto | ollanet alias, machine name, or `host:port`. |
| `--model` | ranked | Exact model name. Skips the tool-call probe. |
| `--only-check` | all that can run | Repeatable check id. An id that cannot run at this level, pass, or network setting exits 2 and names the requirement. |
| `--network` | off | Dead links, registries, OSV advisories, and an endoflife.date refresh. Also checks same-org GitHub links during public readiness. |
| `--going-public` | off | Run `public-readiness`. Also enabled by config. Does not turn on `--network`. |
| `--history` | off | With public readiness, scan past revisions for machine paths and private hostnames. Exits 2 without that check. |
| `--include-fixtures` | off | Scan `fixture/`, `fixtures/`, `__fixtures__/`, `testdata/`, and `demo-runs/`. `tests/` is scanned either way. Config `include_fixtures: true` does the same. |
| `--since` | full tree | A `YYYY-MM-DD` date uses `git log --since`. Anything else is `git diff <ref> HEAD`. A git failure exits 2. |
| `--untouched-for` | off | `180d` form. Keeps files with no commit in that many days, and files with no commit date. |
| `--out` | `./runs/<repo>` | Report directory. `<repo>` is the checkout's basename, under the current working directory. A path inside the scanned repo exits 2. |
| `--resume` | off | Skip a file only when the stored result is `ok`, the SHA-1 matches, and the stored level and passes cover this run. A Level 1 result does not satisfy Level 2. |
| `--limit` | none | Integer greater than 0. At Level 1 it caps files in path order. At Level 2 and above it caps the model file list after ranking. Mechanical checks still see the rest. |
| `--min-confidence` | `0.65` | Judgment candidates below this stay out of the totals. Must be from 0 to 1. |
| `--verify` | on | Run the skeptic. |
| `--no-verify` | | Skip the skeptic. Judgment findings stay unverified and do not count. |
| `--double-check` | off | Second opinion at Level 2. Level 3 and 4 already run it. |
| `--no-double-check` | | Skip the second opinion. Cannot be combined with `--double-check`. |
| `--fail-on` | off | `high`, `medium`, or `low`. Exit 4 when a confirmed finding meets that floor. Advisories and info notes do not count. |
| `--fail-on-advisory` | off | `low`, `moderate`, `high`, or `critical`. Exit 4. Requires `--network` and the `deps` pass. |
| `--baseline` | previous advisories in this run dir | A directory containing `advisories.json` or `summary.json`, or a JSON file. Missing path exits 2. The file is not modified. |
| `--no-cache` | off | Do not read or write the OSV cache. |
| `--cache-ttl` | `24h` | `6h`, `24h`, `7d`, or any `<n>m`, `<n>h`, `<n>d`. |
| `--timeout` | `120000` | Milliseconds for each model call, and for the tool-call probe. |
| `--max-tokens` | `2048` | Completion cap on each model call. |
| `--tool-rounds` | `8` | Skeptic tool rounds, at least 1. Config `model.tool_rounds` is the same knob. The last round asks for JSON and offers no tools. |
| `--dry-run` | off | Print the plan as JSON and exit. No model call, no fallback, no report files. |
| `-h`, `--help` | | Print usage to stderr and exit 2. |

## What --dry-run prints

One JSON object on stdout:

- `repo`, `level`, `level_name` (`offline`, `targeted`, `audit`, `architecture`), `level_source` (`default`, `flag`, or `config`)
- `passes`, `include_fixtures`, `pinned`
- `eligible`: files the mechanical pass would see (`path`, `surface`, `bytes`)
- `judgment`: files the model would see, empty at Level 1
- `surfaces`: file counts by pass
- `bytes`
- `estimated_model_calls`: the judgment file count, plus one at Level 4. The field `estimate` is the note `stage 1 calls before the skeptic`

## evergreen-all

Walks a workspace. The workspace directory counts if it is a git repo. Child directories count when they contain `.git`. `node_modules`, `.git`, `runs`, `vendor`, `third_party`, `third-party`, `bower_components`, and dot-directories are skipped. Lockfiles that sit outside those repos are listed as not scanned. Their contents are not read.

| Flag | Default | Behavior |
| --- | --- | --- |
| `--workspace` | required | Directory to walk. Missing directory exits 2. |
| `--runs` | `./runs` | Workspace output, under the current directory. Each repo is written to `<runs>/<repo-name>`, which has to sit outside that repo. |
| `--resume` | off | Forwarded to each repo as `--resume`. |
| `--plan` | off | Dry-run each repo, print `<name>  <files> files  <bytes> bytes`, list unscanned lockfiles, then stop. Does not write `SUMMARY.md` or `advisories.json`. |
| `--baseline` | previous `advisories.json` in the runs directory | Compare against another rollup. Missing path exits 2. |
| `--level`, `--pass` | same as `evergreen` | Forwarded. A bare workspace run is Level 2 and follows the same fallback. |
| `--network` | off | Forwarded. |
| `--going-public`, `--history`, `--include-fixtures` | off | Forwarded. |
| `--fail-on`, `--fail-on-advisory` | off | Forwarded. Exit 4 from any repo becomes the workspace exit code. |
| `-h`, `--help` | | Usage on stderr, exit 2. |

Any other `evergreen` flag is forwarded too, including `--endpoint`, `--host`, and `--model`. `--out` is not forwarded. Each repo's output path is `<runs>/<repo-name>`.

A workspace run writes `SUMMARY.md` and `advisories.json` in the runs directory, and keeps the last 12 previous rollups in `.history/`. Per-repo reports are the same files `evergreen` writes. See [Output](/docs/output).

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | The run finished. A defaulted Level 2 that fell back to Level 1 is also 0. |
| `1` | Error. Includes an explicit Level 2 or higher with no model, and `evergreen models` when nothing is available. |
| `2` | Usage. Unknown flag, missing repo or workspace, bad level or pass, `--out` inside the repo, bad config, missing baseline, `--since` or `--history` used wrong. `--help` is also 2. |
| `3` | Five model or endpoint failures in a row. `evergreen-all` stops at the first repo that exits 3. |
| `4` | A finding met `--fail-on`, or an advisory met `--fail-on-advisory`. |
| `130` | Interrupted. |

Next: [Config](/docs/config) · [Output](/docs/output)
