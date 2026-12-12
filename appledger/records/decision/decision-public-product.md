---
format_version: 0.1.0
id: decision-public-product
kind: decision
title: Ship Evergreener as a public package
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
  - id: public-package
    statement: The v1 spec specifies an MIT npm package named evergreener and a site at evergreener.dev.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-v1-spec
    scope:
      repository_id: repo-home
      limitations:
        - The spec was read. npm and the domain were not queried.
data:
  status: accepted
  choice: Classify Evergreener as a product. The publishable package is the repository root, MIT, public name evergreener. The public page is a separate FilePress site. Archetype product stays unconfirmed until the operator locks the brief.
  rationale: The spec asks for a public sibling. BugSweeper's internal-tool classification belongs to that repo. Init's product archetype matches the spec and is still waiting on operator confirmation.
  alternatives:
    - Private package, matching BugSweeper
  authority: docs/v1-spec.md, present before this session. Confirm before leaving plan.
---

Do not publish, and do not create the Pages project, until the operator asks.
