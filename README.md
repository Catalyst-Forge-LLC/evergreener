# Evergreener

Evergreener scans a git repository for stale docs, agent instructions, and project facts. Mechanical checks need no model. Judgment findings go through a skeptic that has to read the repo. The dashboard only reads the run files.

It is the public sibling of [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper). BugSweeper looks for bugs. Evergreener looks for things that went out of date. Both stay read-only toward the repository under scan.

```bash
pnpm install
pnpm evergreen -- ./my-repo --checks mechanical --out ../runs/my-repo
pnpm dev
```

`pnpm dev` claims LocalSlip lease `evergreener` on port **5215** and binds `127.0.0.1`. Open `http://127.0.0.1:5215`. With no `runs/` directory the dashboard loads `fixtures/demo-runs`.

`evergreen-all` walks a workspace. The name is not `sweep-all`, because BugSweeper already ships that bin.

```bash
pnpm evergreen-all -- --workspace ./projects --checks mechanical --runs ../evergreen-runs
```

`--out` and `--runs` must sit outside the scanned repo. `--network` is the only switch that allows outbound link and registry checks.

The git host is GitHub: [Catalyst-Forge-LLC/evergreener](https://github.com/Catalyst-Forge-LLC/evergreener). That repository is not created yet. The docs site lives in `site/` for `https://evergreener.dev`. `pnpm ship` delegates to that site. Do not ship until the Pages project exists.

## Verify

```bash
pnpm verify
```

That runs the type check and the Vitest suite.
