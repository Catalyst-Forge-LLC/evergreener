---
title: Know what in your repo has gone stale.
description: "A read-only, local-first scan for what in a repository is no longer current: dependencies, runtimes, CI, docs, facts, and agent files. It stays offline unless you pass --network."
order: 0
---

<section class="stage" aria-label="Evergreener overview">
<div class="copy">
<h1>Know what in your repo has gone stale.</h1>
<p class="lede">Evergreener finds what was right when it was written and has since aged: dependencies, runtimes, CI, docs, facts, and agent files. It only reads. Your repo stays as it is.</p>
<a class="cta" href="/docs/install">Install Evergreener</a>
<div class="finding" aria-live="polite">
<h2>The agent file names a script that is gone</h2>
<p class="where">Medium, AGENTS.md line 4</p>
<p class="detail">“pnpm sweep” is no longer a package script.</p>
<button type="button">Fix it and rescan</button>
</div>
</div>
<div class="tree">
<img src="/art/bonsai.webp" alt="A bonsai with two brown patches" width="942" height="1269">
<img class="stale" src="/art/bonsai.webp" alt="" style="--patch: radial-gradient(21% 11% at 17% 47%, #000 62%, transparent 100%)">
<img class="stale" src="/art/bonsai.webp" alt="" style="--patch: radial-gradient(19% 10% at 79% 34%, #000 62%, transparent 100%)">
<button type="button" style="left: 17%; top: 47%" aria-label="The README quotes last year’s price" aria-pressed="false" data-where="Low, README.md line 12" data-detail="A pricing note is due for a check."></button>
<button type="button" style="left: 79%; top: 34%" aria-label="The agent file names a script that is gone" aria-pressed="true" data-where="Medium, AGENTS.md line 4" data-detail="“pnpm sweep” is no longer a package script."></button>
</div>
</section>

The findings above are a sample, not a live scan. The scanner does not write inside the target repository. Outbound checks stay off unless you pass `--network`. A bare run is Level 2 and looks for a local model. With no model found it falls back to Level 1, says so, and exits 0.

## Three steps

<ol class="steps">
  <li><strong>Install</strong> <code>npm i -g evergreener</code>, or <code>npx -p evergreener evergreen</code> to run it without installing. <a href="/docs/install">Install</a></li>
  <li><strong>Scan</strong> <code>evergreen ./my-repo</code> writes a report outside that repo. Pass <code>--level 1</code> when you want mechanical checks only.</li>
  <li><strong>Read</strong> Open <code>runs/&lt;repo&gt;/EVERGREEN.md</code>, or run <code>pnpm dev</code> and read the dashboard at <code>127.0.0.1:5215</code>.</li>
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

<script src="/bonsai.js" defer></script>
