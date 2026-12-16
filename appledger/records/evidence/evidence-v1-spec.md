---
format_version: 0.1.0
id: evidence-v1-spec
kind: evidence
title: v1 spec defines the public freshness scanner
record_status: active
created_at: 2026-12-12T20:55:00Z
updated_at: 2026-12-12T20:55:00Z
recorded_by:
  id: cursor-agent
  type: agent
visibility: internal
relations: []
claims: []
data:
  evidence_kind: document
  repository_id: repo-home
  source: docs/v1-spec.md
  result: The spec defines Evergreener as an MIT npm package and an evergreener.dev FilePress site. It scans git repos read-only, splits mechanical checks from skeptic-verified judgment, writes run files outside the repo, and mirrors BugSweeper's CLI, SvelteKit UI, and skeptic pipeline. Outbound network checks are opt-in. Fix PRs and a GitHub App are deferred. ollanet is an optional dynamic import.
  limitations:
    - The spec was read. No scanner has been built yet.
    - BugSweeper's package and ledger were read as the sibling. Its private-package classification was not copied.
---

The operator placed this spec in the repo before kickoff and named BugSweeper as the near sibling.
