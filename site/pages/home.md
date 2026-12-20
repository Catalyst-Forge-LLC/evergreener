---
title: Know what in your repo has gone stale.
description: "A read-only, local-first scan for what in a repository is no longer current: dependencies, runtimes, CI, docs, facts, and agent files. It stays offline unless you pass --network."
order: 0
---

<div class="value-hero">
  <div>
    <p class="value-kind">Read-only scanner</p>
    <h1>Know what in your repo has gone stale.</h1>
    <p class="value-lede">Evergreener scans a repository for what was right when it was written and has since aged: dependencies, runtimes and CI, docs, facts, and agent files.</p>
    <div class="cta-row">
      <a class="cta cta-primary" href="/docs/install">Install</a>
      <a class="cta cta-secondary" href="/docs">Read the docs</a>
    </div>
    <p class="value-limit">The scanner does not write inside the target repository. Outbound checks stay off unless you pass <code>--network</code>. A bare run is Level 2 and looks for a local model. With no model found it falls back to Level 1, says so, and exits 0.</p>
  </div>
  <figure class="value-proof">
    <figcaption>Sample finding, in the shape of <code>EVERGREEN.md</code></figcaption>
    <pre><code># Evergreen — grove
Level 2 (targeted), network off. Partial: docs, deps.
<br>
## Mechanical
- **low** `README.md:12` Pricing note is due for a check
  The README still quotes last year's price.
<br>
## Confirmed judgment
- **medium** `AGENTS.md:4` Agent file names a script that is gone
  `pnpm sweep` is not a package script. The skeptic read the file.</code></pre>
    <p class="value-note">Illustrative excerpt, not a live scan. The dashboard reads the same run files.</p>
  </figure>
</div>

## Three steps

<ol class="steps">
  <li><strong>1 · Install</strong> <code>npm i -g evergreener</code>, or <code>npx -p evergreener evergreen</code> to run it without installing. <a href="/docs/install">Install</a></li>
  <li><strong>2 · Scan</strong> <code>evergreen ./my-repo</code> writes a report outside that repo. Pass <code>--level 1</code> when you want mechanical checks only.</li>
  <li><strong>3 · Read</strong> Open <code>runs/&lt;repo&gt;/EVERGREEN.md</code>, or run <code>pnpm dev</code> and read the dashboard at <code>127.0.0.1:5215</code>.</li>
</ol>

Mechanical checks are deterministic. A local model can propose judgment findings, and a skeptic has to read the repo before those findings count. [Checks](/docs/checks) lists what runs today. [Output](/docs/output) explains the run label, including fallback, network, and partial passes.

## Part of the Catalyst Forge toolkit

- [BugSweeper](https://github.com/Catalyst-Forge-LLC/bugsweeper) looks for bugs. Evergreener looks for what went stale. Same read-only local shape.
- [ollanet](https://ollanet.dev/) discovers local models. A bare Evergreener run is Level 2 and uses that discovery when a model is needed.
- [FilePress](https://getfilepress.com/) builds this site from Markdown.
- [LocalSlip](https://localslip.dev/) reserves port 5215 for the dashboard and 5216 for these docs.
- [LocalHelm](https://localhelm.dev/) runs and ships local projects. The Evergreener package is the repository root.
- [xFacts](https://xfacts.dev/) supplies the labels. Evergreener checks [AppFacts](https://appfacts.dev/) and [FeatureFacts](https://featurefacts.dev/) against the repo.

The rest of the shelf is at [catalystforge.com/tools](https://catalystforge.com/tools/).
