---
format_version: 0.1.0
id: decision-github-host
kind: decision
title: Host the repository on GitHub and publish the site at evergreener.dev
record_status: active
created_at: 2026-12-13T04:51:05Z
updated_at: 2026-12-13T04:51:05Z
recorded_by:
  id: cursor-agent
  type: agent
visibility: internal
relations:
  - type: verified_by
    target: evidence-github-domain
claims:
  - id: git-host
    statement: The operator chose GitHub as the git host and evergreener.dev as the public domain.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-github-domain
    scope:
      repository_id: repo-home
      limitations:
        - The GitHub repository is not created and has not been pushed.
        - The Cloudflare account and whether the domain is registered were not stated.
data:
  status: accepted
  choice: Use GitHub at https://github.com/Catalyst-Forge-LLC/evergreener and the public domain https://evergreener.dev.
  rationale: The operator named GitHub as the host and evergreener.dev as the domain. The URL matches the org already used for BugSweeper and the link already written in the FilePress config.
  alternatives:
    - Leave the git host and domain unset until the first push and the first ship
  authority: Operator reply on 2026-12-13
---

Creating the GitHub repository, pushing, and shipping stay unauthorized until the operator asks.
