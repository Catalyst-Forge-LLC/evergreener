<script lang="ts">
  import { getContext } from "svelte";
  import { surfaceLabel } from "#lib/format";
  import type { PassName } from "#lib/types";
  import type { SweepStore } from "#lib/sweep-store.svelte";

  const store = getContext<SweepStore>("sweep");
  const metrics = $derived(store.snapshot.metrics);
  const passes: PassName[] = ["deps", "runtime", "code", "data", "docs", "agents", "media", "governance"];
  const label = $derived(store.snapshot.repos.length === 1 ? store.snapshot.repos[0].label : null);

  function heat(score: number | null): string {
    if (score == null) return "";
    const alpha = 0.15 + (1 - score / 100) * 0.55;
    return `background: rgba(227, 106, 93, ${alpha})`;
  }
</script>

<svelte:head><title>Overview · Evergreener</title></svelte:head>

<section data-testid="dashboard">
  <div class="page-head">
    <div>
      <h2>Overview</h2>
      <p class="lede">A score is only the passes that ran. An empty cell was not examined. Advisories stay off this heatmap. Open Findings to read the items, or open EVERGREEN.md inside each repo folder under the runs directory.</p>
    </div>
  </div>
  {#if label}<p class="banner" data-testid="run-label">{label}</p>{/if}

  <div class="heatmap" data-testid="heatmap">
    {#each passes as pass (pass)}
      <a class="heat" class:unexamined={metrics.surfaces[pass] == null} href={"/findings?surface=" + pass} style={heat(metrics.surfaces[pass])}>
        <span>{surfaceLabel(pass)}</span>
        <strong data-testid={"heat-" + pass}>{metrics.surfaces[pass] == null ? "—" : metrics.surfaces[pass]}</strong>
        {#if metrics.surfaces[pass] == null}<span>not examined</span>{/if}
      </a>
    {/each}
  </div>

  <div class="metrics">
    <a class="metric" href="/findings"><span class="k">Repos</span><span class="v" data-testid="metric-repos">{metrics.reposScanned}</span><span class="s">{metrics.reposTotal} in this folder</span></a>
    <a class="metric" href="/findings"><span class="k">Files</span><span class="v">{metrics.filesScanned}</span><span class="s">eligible</span></a>
    <a class="metric high" href="/findings?lane=mechanical&severity=high"><span class="k">Mechanical high</span><span class="v">{metrics.mechanical.high}</span></a>
    <a class="metric medium" href="/findings?lane=judgment"><span class="k">Confirmed judgment</span><span class="v" data-testid="metric-confirmed">{metrics.confirmed.high + metrics.confirmed.medium + metrics.confirmed.low}</span></a>
    <a class="metric" href="/findings?verdict=uncertain"><span class="k">Uncertain</span><span class="v">{metrics.uncertain}</span></a>
    <a class="metric" href="/findings?verdict=rejected"><span class="k">Rejected</span><span class="v">{metrics.rejected}</span></a>
  </div>

  <div class="table-wrap">
    <table class="data">
      <thead>
        <tr><th>Repo</th><th>Label</th><th>Advisories</th><th>Status</th></tr>
      </thead>
      <tbody>
        {#each store.snapshot.repos as repo (repo.name)}
          <tr>
            <td><a href={"/findings?repo=" + encodeURIComponent(repo.name)}>{repo.name}</a></td>
            <td>{repo.label || "—"}</td>
            <td>{repo.advisoriesChecked === false ? "not checked" : repo.advisoriesChecked == null ? "—" : repo.advisoryTotal}</td>
            <td>{repo.status}</td>
          </tr>
        {:else}
          <tr><td colspan="4">No runs in this folder yet. Open Sweep to scan a repo, or keep the demo fixture.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
