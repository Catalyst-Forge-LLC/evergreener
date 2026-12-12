---
format_version: 0.1.0
id: decision-evergreen-all
kind: decision
title: Name the workspace command evergreen-all
record_status: active
created_at: 2026-12-12T21:10:00Z
updated_at: 2026-12-12T21:10:00Z
recorded_by:
  id: cursor-agent
  type: agent
visibility: internal
relations:
  - type: verified_by
    target: evidence-operator-lock
claims:
  - id: bin-name
    statement: The operator chose evergreen-all over sweep-all.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-operator-lock
    scope:
      repository_id: repo-home
      limitations:
        - The choice was a chat reply. The bin is recorded in package.json.
data:
  status: accepted
  choice: Ship the workspace scanner as the bin evergreen-all and the file engine/evergreen-all.mjs.
  rationale: BugSweeper already ships a sweep-all bin. Both packages should be installable together.
  alternatives:
    - Keep the spec name sweep-all
  authority: Operator reply on 2026-12-12
---

The single-repo bin stays evergreen.
