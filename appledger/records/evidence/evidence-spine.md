---
format_version: 0.1.0
id: evidence-spine
kind: evidence
title: Mechanical scan and demo dashboard
record_status: active
created_at: 2026-12-12T21:11:00Z
updated_at: 2026-12-12T21:11:00Z
recorded_by:
  id: cursor-agent
  type: agent
visibility: internal
relations: []
claims: []
data:
  evidence_kind: document
  repository_id: repo-home
  source: tests/engine.test.ts
  result: pnpm verify passed on 2026-12-12 (svelte-check 0 errors, vitest 3 files and 7 tests). The engine test writes summary.json and EVERGREEN.md outside the fixture repo. The dashboard on http://127.0.0.1:5215 loaded fixtures/demo-runs with docs score 62, one confirmed judgment, and the findings and sweep pages.
  limitations:
    - Judgment has not been run against a live model.
    - The embedded browser blocked clipboard writes. The refresh prompt was shown in a selectable field instead.
    - The FilePress site built locally. It was not shipped.
---

The CLI test and the loopback dashboard check are the evidence for the spine.
