---
title: Install
description: "Install Evergreener from npm with npm i -g evergreener, or run it from a clone with pnpm."
---

Node 20 or newer.

```bash
npm i -g evergreener
evergreen --help
evergreen ./my-repo --level 1
```

`npm i -g evergreener` puts `evergreen` and `evergreen-all` on your PATH. The package name and the command names differ, so the no-install form is `npx -p evergreener evergreen ./my-repo --level 1` rather than a bare `npx evergreener`.

The same commands work across a workspace:

```bash
evergreen-all --help
evergreen-all --workspace ./projects --level 1 --runs ../evergreen-runs
```

## From a clone

To work on Evergreener itself, or to run the dashboard, clone the repository. That needs git and pnpm as well.

```bash
git clone https://github.com/Catalyst-Forge-LLC/evergreener
cd evergreener
pnpm install
pnpm evergreen -- --help
pnpm evergreen -- ./my-repo --level 1
```

`pnpm evergreen --` is required. pnpm would otherwise treat `--level` as its own flag. The same form runs the workspace command:

```bash
pnpm evergreen-all -- --help
pnpm evergreen-all -- --workspace ./projects --level 1 --runs ../evergreen-runs
```

`--out` and `--runs` have to sit outside the scanned repo. A Level 1 run needs no model. The dashboard is separate:

```bash
pnpm dev
```

That claims LocalSlip lease `evergreener` on port **5215** and binds `127.0.0.1`. Open `http://127.0.0.1:5215`. With no `runs/` directory it loads the demo fixture.

## Names

The package name is `evergreener`. The commands are `evergreen` and `evergreen-all`. `evergreen-all` is named that way so it can sit beside BugSweeper's `sweep-all`.

Next: [Checks](/docs/checks) · [CLI](/docs/cli)
