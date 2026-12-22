---
format_version: 0.1.0
id: decision-github-host
kind: decision
title: Host the repository on GitHub and publish the site at evergreener.dev
record_status: active
created_at: 2026-12-13T04:51:05Z
updated_at: 2026-12-22T12:40:00Z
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
        - The GitHub repository is public at https://github.com/Catalyst-Forge-LLC/evergreener.
        - evergreener.dev is registered and the site is live. The Cloudflare account name was not recorded.
data:
  status: accepted
  choice: Use GitHub at https://github.com/Catalyst-Forge-LLC/evergreener and the public domain https://evergreener.dev.
  rationale: The operator named GitHub as the host and evergreener.dev as the domain. The URL matches the org already used for BugSweeper and the link already written in the FilePress config.
  alternatives:
    - Leave the git host and domain unset until the first push and the first ship
  authority: Operator reply on 2026-12-13
---

The GitHub repository is public and evergreener.dev is live. A later push or ship waits for an explicit request. On 2026-12-13 the repository had not been created yet.
