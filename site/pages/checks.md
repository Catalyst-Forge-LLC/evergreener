---
title: Checks
description: Mechanical, judgment, and opt-in network checks.
order: 3
---

Evergreener is meant to find anything in a repo that has gone stale. The engine covers part of that today; the gaps are listed at the end of this page.

Checks are organized by level and pass. Level 1 runs the mechanical checks offline. Level 2 adds a local-model pass over the files where staleness concentrates. Level 3 audits every file. Level 4 reasons across files about outdated approaches and data structures. Passes (`deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`) choose what is examined. `--network` is separate and no level turns it on. The full mapping is in `docs/v1-spec.md`; Levels 2 to 4 and the passes are not in the engine yet.

Mechanical checks (Level 1) run with no model: EOL runtimes and CI pins, `.env.example` drift, passed TODO dates, stale README media, broken CODEOWNERS paths, skipped tests without a note, past fixture dates, and `<!-- evergreen: verify-by 2027-06 -->` annotations.

Judgment checks (Level 2 and up) need a model: time-anchored copy, factual drift, docs that disagree with the code, stale agent instructions, retired terminology, legacy code fossils, and governance drift.

`dead-links` and `archived-deps` run only with `--network`.

Not yet covered: dependency age and supersession beyond npm's deprecation flag, ecosystems other than npm, end-of-life runtimes other than Node, and aging schemas or data structures. Judgment checks read one file at a time and have not yet been run against a live model.

