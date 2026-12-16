---
title: Find what went stale.
description: "Evergreener scans a git repo for anything that has gone stale: dependencies, outdated approaches, runtimes and CI, docs, facts, and agent files. It stays read-only and offline unless you ask for network checks."
order: 0
---

Evergreener is the public sibling of [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper). BugSweeper asks whether code is wrong. Evergreener asks whether something is still true, still current, and still the right approach. It looks past docs: dependencies, legacy idioms and shims, schemas, end-of-life runtimes, CI pins, facts that drifted, and agent instruction files. [Checks](/checks) lists what the engine covers today and what it does not yet. Point it at a checkout. Mechanical checks are deterministic. A local model can propose judgment findings, and a skeptic has to read the repo before those findings count.

The scanner does not write inside the target repository. Outbound checks stay off unless you pass `--network`.

```bash
pnpm install
pnpm evergreen -- ./my-repo --level 1
pnpm dev
```

The dashboard listens on `127.0.0.1:5215`. With no `runs/` directory it loads the demo fixture.

[Install](/install) · [CLI](/cli) · [Checks](/checks)

## Part of the Catalyst Forge toolkit

- [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper) looks for bugs. Evergreener looks for what went stale. Same read-only local shape.
- [ollanet](https://ollanet.dev/) discovers local models for the optional judgment pass.
- [FilePress](https://getfilepress.com/) builds this site from Markdown.
- [LocalSlip](https://localslip.dev/) reserves port 5215 for the dashboard and 5216 for these docs.
- [LocalHelm](https://localhelm.dev/) runs and ships local projects. The Evergreener package is the repository root.
- [xFacts](https://xfacts.dev/) supplies the labels. Evergreener checks [AppFacts](https://appfacts.dev/) and [FeatureFacts](https://featurefacts.dev/) against the repo.

The rest of the shelf is at [catalystforge.com/tools](https://catalystforge.com/tools/).

