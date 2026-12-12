---
title: Checks
description: Mechanical, judgment, and opt-in network checks.
order: 3
---

Mechanical checks run with no model: EOL runtimes and CI pins, `.env.example` drift, passed TODO dates, stale README media, broken CODEOWNERS paths, skipped tests without a note, past fixture dates, and `<!-- evergreen: verify-by 2027-06 -->` annotations.

Judgment checks need a model: time-anchored copy, factual drift, docs that disagree with the code, stale agent instructions, retired terminology, legacy code fossils, and governance drift.

`dead-links` and `archived-deps` run only with `--network`.
