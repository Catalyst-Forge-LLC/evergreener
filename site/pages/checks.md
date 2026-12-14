---
title: Checks
description: Mechanical, judgment, and opt-in network checks.
order: 3
---

Evergreener finds anything in a repo that has gone stale. Checks are organized by level and pass. Level 1 runs the mechanical checks offline. Level 2 adds a local-model pass over the files where staleness concentrates, with a repo-facts block on every call. Level 3 audits every eligible file and puts every confirmation through a second opinion. Level 4 reasons across files about outdated approaches and aging data structures. Passes (`deps`, `runtime`, `code`, `data`, `docs`, `agents`, `media`, `governance`) choose what is examined. `--network` is separate and no level turns it on.

Level 1, with no model, covers end-of-life runtimes and CI pins (Node ranges plus Python, Go, Ruby, and PHP), `.env.example` drift, retired tool configs, passed TODO dates, stale README media, broken CODEOWNERS paths, skipped tests, past fixture dates, `<!-- evergreen: verify-by 2027-06 -->` annotations, superseded dependencies, polyfills the declared runtime already ships, and missing paths in agent files.

With `--network`, Level 1 also checks dead links, deprecated or archived dependencies, packages a major version or 18 months behind, and known advisories from OSV. Advisory findings have their own severity and do not change the freshness score. A run without `--network` says advisories were not checked.

Level 2 and 3 judgment checks cover time-anchored copy, factual drift, docs that disagree with the code, stale agent instructions, dependency drift, retired terminology, single-file code fossils, and governance drift. Level 3 and 4 add aging data models. Level 4 adds cross-file outdated approaches. Those judgment checks are implemented and tested against a mocked model. They have not been run against a live local model.

