---
title: Install
description: "Clone Evergreener and run it with pnpm. The npm package is not published yet."
---

Node 20 or newer, git, and pnpm. The package is not on npm yet, so install from the repository.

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

## When npm exists

Publishing is a separate step. Nothing is on the registry yet, so `npm i -g evergreener` and `npx evergreener` do not work today.

After a release, `npm i -g evergreener` puts `evergreen` and `evergreen-all` on your PATH. The package name and the command names differ, so the no-install form is `npx -p evergreener evergreen` rather than a bare `npx evergreener`.

Next: [Checks](/docs/checks) · [CLI](/docs/cli)
