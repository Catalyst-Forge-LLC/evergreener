---
format_version: 0.1.0
id: decision-loopback-lease
kind: decision
title: Pin the dashboard and the docs preview to loopback leases
record_status: active
created_at: 2026-12-12T21:10:00Z
updated_at: 2026-12-12T21:10:00Z
recorded_by:
  id: cursor-agent
  type: agent
visibility: internal
relations: []
claims: []
data:
  status: accepted
  choice: Claim LocalSlip lease evergreener on port 5215 and evergreener-site on port 5216. Bind both to 127.0.0.1. Do not add the localslip package as a dependency.
  rationale: BugSweeper already holds 5213 and 5214. The next free pair keeps the sibling dashboards from colliding. The scanner reads local files, so the UI stays on loopback.
  alternatives:
    - Share BugSweeper's port
    - Bind 0.0.0.0
  authority: Phase 1 brief left the port to scaffold time. The operator locked that brief.
---

`pnpm dev` claims the app lease. `pnpm --dir site dev` claims the site lease.
