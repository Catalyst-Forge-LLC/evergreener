---
format_version: 0.1.0
id: decision-sibling-shape
kind: decision
title: Follow BugSweeper's scan shape
record_status: active
created_at: 2026-12-12T20:55:00Z
updated_at: 2026-12-12T20:55:00Z
recorded_by:
  id: cursor-agent
  type: agent
visibility: internal
relations:
  - type: verified_by
    target: evidence-v1-spec
claims:
  - id: sibling-pipeline
    statement: The spec says Evergreener mirrors BugSweeper's CLI, SvelteKit UI, skeptic pipeline, jailed RepoTools, and run artifacts.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-v1-spec
    scope:
      repository_id: repo-home
      limitations:
        - BugSweeper's package.json bin map was read. The two sweep-all names collide if both are installed globally.
data:
  status: accepted
  choice: Use BugSweeper's pipeline and dashboard shape. Engine files are evergreen.mjs, sweep-all.mjs, mechanical.mjs, repo-tools.mjs, and ollanet-bridge.mjs. UI routes are /, /findings, and /sweep, plus a Surface Freshness Heatmap and Copy Refresh Prompt. Exit codes match BugSweeper, with 4 added for --fail-on.
  rationale: The operator called BugSweeper a very near sibling, and the spec repeats that alignment. The public-package decision is the intentional split.
  alternatives:
    - A different UI stack or a hosted review app
  authority: Operator note in this session, plus docs/v1-spec.md
---

The workspace command name is still open. BugSweeper already publishes a sweep-all bin.
