---
title: Introduction
description: "Evergreener asks whether something in a repository is still current. It is not a bug finder."
---

Evergreener asks whether something in a repository is still true, still current, and still the right approach. It is not a bug finder. Point it at a git checkout. It reads tracked files and writes the report outside that repository.

A bare run is Level 2. Mechanical checks always run. Judgment findings come from a local model, and a skeptic has to read the repo before a judgment finding counts. With no model found, a bare run falls back to Level 1, prints a warning, exits 0, and records the fallback in the run label. An explicit `--level 2` or higher with no model exits 1.

Outbound checks stay off unless you pass `--network`. "Clean" means the checks that ran found nothing.

## In these docs

- [Install](/docs/install) — clone, pnpm, and the unpublished npm package
- [Checks](/docs/checks) — what each level and pass covers
- [ollanet](/docs/ollanet) — how a model is chosen
- [CLI](/docs/cli) — every flag on `evergreen` and `evergreen-all`
- [Config](/docs/config) — `evergreener.config.json` and environment variables
- [Output](/docs/output) — the files a run writes, and how to read the label
- [CI](/docs/ci) — an explicit Level 1 gate

[About](/about) is the short version: what it is, what it is not, and the names.
