# Evergreener — Phase 1 architecture brief

_Structured capture of planning and architecture **before** code scaffolding. Goal: Phase 2 (or a new agent/session) can start from this file plus `appledger/` without re-reading the whole Phase 1 chat._

**Status:** `draft`  
**Last updated:** 2026-12-12  
**Source:** `docs/v1-spec.md`, plus BugSweeper as the near sibling (`Z:\workspace\bugsweeper`).  
**Phase 1 exit:** Do not mark the `plan` phase complete in `appledger/profiles/forgetrail.yaml` until this brief is **locked** and the operator has confirmed the public-product classification.

---

## 1. Problem and outcome

**What we are building (2–4 sentences):**

Evergreener scans a git repository for stale facts, docs, agent instructions, and project conventions, then writes a high-signal refresh report. Mechanical checks are deterministic. Judgment findings go through a two-stage local-model pass that must cite evidence. A local SvelteKit dashboard reads those run files. The package is the public sibling of BugSweeper: same CLI, skeptic pipeline, jailed repo tools, and run-artifact shape, published as MIT `evergreener` with docs at [evergreener.dev](https://evergreener.dev).

**Project archetype:** `product` _(proposed from `docs/v1-spec.md`; init's default until the operator confirms. BugSweeper is `internal-tool` and stays private. Evergreener does not inherit that classification.)_

**What “done” looks like for v1 (measurable where possible):**

- `evergreen ./my-repo` completes a read-only scan and writes `EVERGREEN.md`, `summary.json`, and `files/*.json` outside the scanned repo.
- `evergreen ./my-repo --checks mechanical` runs with no model.
- `evergreen models` lists localhost and tailnet models when ollanet is present, and a direct `--endpoint` plus `--model` works when it is not.
- The dashboard opens on loopback and shows the Surface Freshness Heatmap, filterable findings, the sweep launcher, and Copy Refresh Prompt, including from `fixtures/demo-runs/` on a fresh clone.
- `pnpm verify` covers the jail, the parsers, the mechanical checks, and the report shape.
- `site/` is a FilePress docs site aimed at Cloudflare Pages. The Pages project and domain attachment stay pending until the operator asks to ship.

---

## 2. Users and hero flow

**Primary user(s):** A person or coding agent refreshing a local checkout: docs, README snippets, agent instruction files, CI pins, and time-anchored claims.

**The single most important workflow (hero flow) end-to-end:**

1. Run `evergreen ./my-repo --resume` (optional `--host` / `--model` or `--endpoint`).
2. The engine lists git-tracked files, runs the mechanical lane, then Stage 1 judgment and Stage 2 skeptic verification.
3. It writes the run under `./runs/<repo>/`, refused if that directory is inside the scanned repo.
4. The dashboard loads that run: heatmap, findings inspector, and a one-click refresh prompt.

**Secondary workflows (if any) for v1:**

- `evergreen models` for ollanet discovery.
- `evergreen ./my-repo --checks mechanical` for CI with no model.
- `evergreen ./my-repo --network` for dead links and archived dependencies.
- `sweep-all --workspace ./projects --resume` for a workspace morning dashboard (`SUMMARY.md`). The command name is an open question because BugSweeper already ships a `sweep-all` bin.

---

## 3. Constraints

- **Technical:** Node 20+, pnpm, MIT. The engine stays zero-dependency when `--endpoint` and `--model` are passed. `ollanet` is a dynamic import. Scans use `git ls-files -z` with `GIT_OPTIONAL_LOCKS=0`. Secret-like files (`.env*`, keys, `.npmrc`, `.netrc`) are refused. `--out` must sit outside the scanned repo. Exit codes match BugSweeper (`0`, `1`, `2`, `3`, `130`) plus `4` for `--fail-on`.
- **Privacy:** Outbound network stays off unless `--network` is passed. Discovery uses `scanNetwork({ lanScan: false })` and does not send repo content to an unapproved LAN host.
- **State persistence:** Run files, triage notes, and demo fixtures live on disk. No account, no cross-device sync, no database.
- **Business / timeline:** No deadline was set.
- **Sibling rule:** Copy BugSweeper's scan architecture and local dashboard shape. Do not copy its private-package rule, its "do not publish" rule, or its product name.
- **Explicit non-goals for v1:** See §10.

---

## 4. Stack and tooling

_Confirmed choices only after user sign-off. Mirror the same choices into `CONTEXT_PROMPT.md` → Tech Stack in Phase 2._

| Area            | Choice | Status | Notes / WHY |
| --------------- | ------ | ------ | ----------- |
| Framework       | SvelteKit 3, Svelte 5, Vite | proposed | Spec and BugSweeper UI. `adapter-node` for the local dashboard. |
| Language        | TypeScript in `src/`, Node ESM in `engine/*.mjs` | proposed | CLI stays a zero-dep script. UI stays typed. |
| DB / backend    | None. `runs/` JSON and Markdown | proposed | Same local-file boundary as BugSweeper. |
| Auth / storage  | None. Triage sidecar `.evergreener-triage.json` under `runs/` | proposed | The only write in a runs directory. |
| Styling         | IBM Plex Sans and Plex Mono, no Tailwind | proposed | BugSweeper's UI kit. The spec does not name another. |
| Deploy / CI     | npm package at the repo root. Docs site in `site/` via FilePress on Cloudflare Pages | proposed | The dashboard stays on `127.0.0.1`. It is not the public site. |
| Git host        | Open | proposed | Not named in the spec. |
| DNS             | Cloudflare | proposed | Spec names Cloudflare Pages. Account and project are not provisioned. |
| Registrar       | Open | proposed | Intended name: `evergreener.dev`. Ownership was not checked. |
| Package manager | pnpm | proposed | Spec. Node `>=20`. |

**State persistence:** Local run files only. PocketBase and auth stay out.

**FilePress (selected by the spec, not scaffolded yet):** Site path `site/`. Intended Pages project `evergreener`, production branch `main`, origin `https://evergreener.dev`. Hosting account is pending. Phase 2 adds `site` scripts that build then upload, and a repository-root `ship` that delegates with `pnpm --dir site run ship`. Those scripts do not authorize provisioning or a deploy.

**LocalSlip (proposed, not claimed):** This machine already runs BugSweeper on lease `bugsweeper` port 5213 and `bugsweeper-site` port 5214. Evergreener needs its own loopback lease at scaffold time. Do not add the `localslip` package as a dependency. Vite reads the port with `localslip get` and `strictPort`.

**LocalHelm (proposed, not enrolled):** Public package directory is the repository root. Enroll only after the operator asks. Publish stays unauthorized until then.

**ollanet (selected):** Optional dynamic import, same pattern as the spec's note on anticonfab and FilePress. Direct `--endpoint` plus `--model` must work with ollanet absent.

---

## 4a. npm release contract (if applicable)

| Public npm name | Stable package directory | Version source | Build / pack and artifact | README source | Release command |
| --- | --- | --- | --- | --- | --- |
| `evergreener` | Repository root (`package.json`, `engine/`, `README.md`) | `package.json` `version` | `pnpm pack` from the root. Bins: `evergreen`, and the workspace bin in §9. No separate generated tarball layout. | Root `README.md` | Operator-requested publish only. LocalHelm is not enrolled. |

The root package is the publishable package. There is no private harness in front of a generated release.

---

## 5. Data model (sketch)

**Core entities:**

- **Run:** one scan of one repo. `summary.json` holds counts by lane and severity, plus freshness scores for code, docs, agent context, and CI.
- **File result:** `runs/<repo>/files/*.json` with `kind`, `check`, `category`, `surface`, `age_days`, `evidence`, `suggested_update`, `verification`.
- **Finding lanes:** Mechanical (verifiable), Confirmed judgment, Uncertain, Rejected. Written up in `EVERGREEN.md`.
- **Triage:** `.evergreener-triage.json` with `open`, `refreshed`, `still-current`, `wontfix`, plus notes. Lives under `runs/`, outside the scanned repo.
- **Repo config (optional, read-only):** `evergreener.config.json` for checks, ignore globs, surface paths, pinned files, and a model hint.
- **Inline annotation:** `<!-- evergreen: verify-by 2027-06 -->` honored by the mechanical pass.
- **Workspace rollup:** `runs/SUMMARY.md` and sweep state from `sweep-all`.

**Relationships:** A workspace has many repos. A repo has many runs. A run has many file results. Triage points at findings and is not committed inside the scanned repo. Demo fixtures under `fixtures/demo-runs/` let the UI load with no scan.

**Existing data / migration:** None. Seed `fixtures/demo-runs/` in Phase 2 so the dashboard works on clone. Shape follows BugSweeper's demo runs, with Evergreener fields.

---

## 6. Integrations and external systems

| Integration | Purpose | Auth / secrets | Risk notes |
| ------------- | ------- | -------------- | ---------- |
| git | `ls-files`, `log`, `blame` inside the resolved repo root | Local git only | Read-only. Refuse paths outside the root and secret-like files. |
| ollanet | `scanNetwork({ lanScan: false })`, `resolveTarget`, model list | None in this package. Dynamic import. | Prefer `self`, then configured tailnet hosts. Never send repo content to an unapproved LAN host. |
| OpenAI-compatible endpoint | Stage 1 JSON candidates and Stage 2 tool loop | Operator `--endpoint`. No cloud key required for a local server. | Ollama via `<endpoint>/v1/chat/completions`. Other compatible servers via `/chat/completions`. Abort the run after 5 consecutive endpoint failures (exit 3). |
| Link and registry checks | `dead-links`, `archived-deps` | None stored | Only when `--network` is set. |
| FilePress / Cloudflare Pages | Docs site | Wrangler auth on the operator machine | Not provisioned in this session. |
| npm | Public package | Operator publish token, later | Do not publish during scaffold. |

---

## 6a. Content-generation pattern (only if LLM-produced content)

The docs site is hand-authored Markdown. The LLM is the scanner, not a seed pipeline for product copy.

| Field | Value |
| ----- | ----- |
| **Pattern** | Runtime model call during a scan. Not build-time seed and not BYO paste. |
| **Provider / model** | Operator-selected. Discovery through ollanet, or `--endpoint` plus `--model`. |
| **Env vars** | None required for the direct-endpoint path. No `OPENAI_API_KEY` in v1. |
| **Ollama launchers** | Not in this repo. ollanet and the operator's own server own model setup. |
| **Validator / paths** | Stage 1 must return strict JSON. Stage 2 tools are `read_file`, `search_repo`, `git_log`, `git_blame` only. Downgrade contradictions. A harsher second opinion is on unless `--no-double-check`. Hide judgment candidates below `--min-confidence` (default `0.65`). |

---

## 7. Hardest problems and risks

1. **Signal quality.** If Stage 2 fails to downgrade weak judgment, the refresh prompts become noise and the product fails its contract.
2. **The jail.** A path escape, a secret read, or an `--out` directory inside the scanned repo breaks the privacy default.
3. **Sibling drift and sibling collision.** The pipeline should stay recognizable next to BugSweeper. The `sweep-all` bin name collides if both packages are installed globally.
4. **Ground truth for staleness.** Stage 1 needs today's date, manifest versions, and recent commit dates. Guessing dates will false-positive "coming soon" and finished migrations.
5. **Network default.** A check that phones home without `--network` breaks the privacy contract. Link checks must stay opt-in.

---

## 8. Architectural decisions (numbered)

**D1. Public product.** MIT npm package `evergreener` and a FilePress site for evergreener.dev. BugSweeper remains the private internal tool. Rejected: matching BugSweeper's `private: true` package.

**D2. Read-only offline default.** Never write inside a scanned repository. Never make outbound requests unless `--network` is passed. Rejected: live link checks on by default, and any `--fix` that edits the target.

**D3. Same pipeline shape as BugSweeper.** Jailed `RepoTools`, mechanical lane, Stage 1 JSON candidates, Stage 2 tool-calling skeptic, run artifacts, SvelteKit routes `/`, `/findings`, `/sweep`. Rejected: a hosted GitHub App in v1.

**D4. Local run files, no database.** `runs/` holds the report, summary, per-file JSON, triage, and the workspace `SUMMARY.md`. Rejected: PocketBase, accounts, and sync.

**D5. Optional ollanet.** Dynamic import for discovery. `--endpoint` and `--model` keep the CLI usable with zero optional dependencies installed. Rejected: a hard dependency on ollanet or a cloud API key.

**D6. Docs site is FilePress, separate from the dashboard.** `site/` publishes to Cloudflare Pages. The SvelteKit app binds loopback and is the local inspector. Rejected: deploying the dashboard as the public site.

**D7. Engine layout.** `engine/evergreen.mjs`, `sweep-all.mjs`, `mechanical.mjs`, `repo-tools.mjs`, `ollanet-bridge.mjs`. UI in `src/`. Tests in `tests/` with Vitest. Rejected: folding the CLI into the SvelteKit server.

**D8. Check catalog.** Twelve v1 checks as specified: six mechanical on by default, six judgment on by default, `dead-links` and `archived-deps` only with `--network`. Inline `evergreen: verify-by` annotations are mechanical. Rejected: adding checks that are not in the spec during the first scaffold.

---

## 9. Open questions (before or during Phase 2)

| # | Question | Owner / resolve by |
| - | -------- | ------------------ |
| 1 | Confirm archetype `product`, the MIT publish intent, and the split from BugSweeper's private package. | Operator, before the brief locks |
| 2 | Workspace bin: keep `sweep-all` (spec) or rename to `evergreen-all` so it can sit beside BugSweeper's `sweep-all`. | Operator, before the brief locks |
| 3 | LocalSlip lease name and port. BugSweeper holds 5213 and 5214. | Phase 2 scaffold, before `pnpm dev` |
| 4 | Git host for this repository. | Operator, before the first push |
| 5 | Is `evergreener.dev` already registered, and in which Cloudflare account? | Operator, before the first ship |
| 6 | Confirm IBM Plex and no Tailwind, matching BugSweeper. | Operator, before the brief locks |
| 7 | IngotVault: whether `Z:\workspace\evergreener` is already inside the vault workspace. | This session, after the first commit. Ask before changing vault config. |

---

## 10. Explicitly out of scope (v1)

- Automatic fix PRs and a `--fix` patch mode.
- A hosted GitHub App.
- Writes inside the scanned repository, other than refusing them.
- Outbound network on the default path.
- Accounts, PocketBase, multi-tenant hosting, and publishing the SvelteKit dashboard.
- npm publish, Cloudflare project creation, and DNS attachment until the operator asks.

---

## 11. First feature batch (post-scaffold)

1. Runnable spine: package, engine entrypoints, jailed repo tools, and a SvelteKit dashboard that loads `fixtures/demo-runs/`.
2. Mechanical checks and report writers (`EVERGREEN.md`, `summary.json`, per-file JSON).
3. Stage 1 and Stage 2 skeptic loop, including `--checks mechanical` with no model.
4. Dashboard heatmap, findings filters, sweep launcher with host/model picker, and Copy Refresh Prompt.
5. Vitest coverage for the jail, parsers, mechanical checks, and report shape.
6. FilePress `site/` with install, CLI, checks, ollanet, config, and CI guides. Ship scripts only. No deploy until asked.

---

## 12. Handoff checklist (before leaving Phase 1)

- [ ] User has confirmed stack, folder shape, data sketch, hero flow, and v1 boundaries
- [ ] This brief is **locked** (no `[draft]` ambiguity) or remaining items are only in §9 Open questions
- [ ] `appledger/` updated: a decision record for each major D#, and the session records the sign-off
- [ ] Phase 2 opener will read **this file**, `appledger/profiles/forgetrail.yaml`, and the latest session record first
