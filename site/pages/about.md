---
title: About
description: "What Evergreener is, what it is not, and the names on the package and the commands."
order: 1
---

Evergreener finds what has gone stale in a git repository: dependencies, outdated approaches, runtimes and CI, docs, facts, and agent instructions. BugSweeper asks whether code is wrong. Evergreener asks whether something is still true, still current, and still the right approach.

## What it is

- A read-only CLI (`evergreen`) and a workspace walker (`evergreen-all`)
- A local dashboard that only reads run files, on `127.0.0.1:5215`
- Mechanical checks with no model, plus an optional local-model judgment pass
- Reports written outside the scanned repository

## What it is not

- Not a bug finder. Wrong behavior is BugSweeper's question
- Not a secret scanner. Use gitleaks or trufflehog for credentials
- Not a hosted service, and not a GitHub App
- Not a writer. It does not commit, patch, or open pull requests
- Not on the network unless you pass `--network`

The model endpoint is yours. A bare run is Level 2 and discovers a local model through [ollanet](/docs/ollanet) when one is available. With no model found, that default falls back to Level 1 and says so. An explicit `--level 2` or higher with no model exits 1.

## Names

| Layer | Name |
| --- | --- |
| Product | Evergreener |
| npm package | `evergreener` |
| GitHub | [Catalyst-Forge-LLC/evergreener](https://github.com/Catalyst-Forge-LLC/evergreener) |
| Commands | `evergreen`, `evergreen-all` |
| Config file | `evergreener.config.json` |
| Report | `EVERGREEN.md` |
| Domain | evergreener.dev |
| Dashboard | `127.0.0.1:5215` (LocalSlip lease `evergreener`) |
| These docs | `127.0.0.1:5216` (LocalSlip lease `evergreener-site`) |

`evergreen-all` is named that way so it can sit beside BugSweeper's `sweep-all`.

The package is not published yet. [Install](/docs/install) is a clone of this repository. After a release, `npm i -g evergreener` is the install, and the commands stay `evergreen` and `evergreen-all`.

Maintained by [Catalyst Forge LLC](https://catalystforge.com/tools/). MIT licensed.
