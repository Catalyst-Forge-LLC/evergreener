---
format_version: 0.1.0
id: decision-ollanet
kind: decision
title: Discover local models through optional ollanet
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
  - id: optional-ollanet
    statement: The spec loads ollanet dynamically and still allows a direct OpenAI-compatible endpoint and model.
    basis: declared
    status: supported
    evidence_refs:
      - evidence-v1-spec
    scope:
      repository_id: repo-home
      limitations:
        - ollanet's API was not called in this session.
data:
  status: accepted
  choice: "Dynamic-import ollanet for scanNetwork with lanScan false, and resolveTarget. Prefer self, then configured tailnet hosts. Route Ollama through the endpoint /v1/chat/completions path and other compatible servers through /chat/completions. Require no cloud API key."
  rationale: The CLI must stay zero-dependency for mechanical CI and for operators who already know their endpoint. Discovery stays local and must not send repo content to an unapproved LAN host.
  alternatives:
    - A hard ollanet dependency
    - A required cloud model key
  authority: docs/v1-spec.md
---

This repo does not own model setup scripts. ollanet and the operator's server do.
