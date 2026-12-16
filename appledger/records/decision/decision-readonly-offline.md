---
format_version: 0.1.0
id: decision-readonly-offline
kind: decision
title: Stay read-only and offline by default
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
  - id: readonly-contract
    statement: The spec forbids writes inside a scanned repo and forbids outbound network calls unless --network is passed.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-v1-spec
    scope:
      repository_id: repo-home
      limitations:
        - Contract is specified. The jail is not implemented yet.
data:
  status: accepted
  choice: Read git-tracked files only. Refuse secret-like files. Refuse an --out directory inside the scanned repo. Keep dead-links and archived-deps behind --network. The only write in a runs directory is .evergreener-triage.json.
  rationale: The spec's core contract is high-signal refresh prompts from a scanner that cannot mutate the target or phone home by surprise.
  alternatives:
    - Default network checks
    - A --fix mode in v1
  authority: docs/v1-spec.md
---

Exit code 4 is reserved for --fail-on threshold breaches. Exit 3 stays the five-failure abort, matching BugSweeper.
