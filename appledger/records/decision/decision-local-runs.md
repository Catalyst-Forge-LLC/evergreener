---
format_version: 0.1.0
id: decision-local-runs
kind: decision
title: Keep scans in local files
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
  - id: local-runs
    statement: The spec stores EVERGREEN.md, summary.json, per-file JSON, triage, and SUMMARY.md on disk.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-v1-spec
    scope:
      repository_id: repo-home
      limitations:
        - Layout is specified. The files do not exist yet.
data:
  status: accepted
  choice: Keep run output, triage notes, and demo fixtures on disk. Do not add a database, accounts, or PocketBase.
  rationale: Each user's scan state is private to the machine. The dashboard reads the same files the CLI writes. That is the persistence model, and it matches the sibling.
  alternatives:
    - PocketBase or another hosted store
  authority: docs/v1-spec.md
---

Phase 2 seeds fixtures/demo-runs so the dashboard loads on clone.
