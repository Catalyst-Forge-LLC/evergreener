---
format_version: 0.1.0
id: decision-filepress-site
kind: decision
title: Publish the docs site with FilePress
record_status: active
created_at: 2026-12-12T20:55:00Z
updated_at: 2026-12-15T03:46:00Z
recorded_by:
  id: cursor-agent
  type: agent
visibility: internal
relations:
  - type: verified_by
    target: evidence-v1-spec
claims:
  - id: filepress-intended
    statement: The spec places a FilePress site in site/ for evergreener.dev on Cloudflare Pages.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-v1-spec
    scope:
      repository_id: repo-home
      limitations:
        - site/ exists and the FilePress guides have been built locally. The Pages project and the domain attachment were not created or verified.
data:
  status: accepted
  choice: Use a nested FilePress site, the same shape as ollanet and BugSweeper's site. Intended Pages project evergreener, production branch main, origin https://evergreener.dev. Root ship will delegate to the site. The dashboard stays on loopback.
  rationale: The spec separates the local inspector from the public docs. FilePress is the docs path already named there.
  alternatives:
    - No public page
    - Publish the SvelteKit dashboard
  authority: docs/v1-spec.md
---

The site directory exists at site/ and the guides have been built locally. Do not run ship until the Pages project exists and evergreener.dev is the domain you want attached.
