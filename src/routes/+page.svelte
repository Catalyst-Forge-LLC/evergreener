<script lang="ts">
  import { getContext } from "svelte";
  import { surfaceLabel } from "#lib/format";
  import type { Surface } from "#lib/types";
  import type { SweepStore } from "#lib/sweep-store.svelte";

  const store = getContext<SweepStore>("sweep");
  const metrics = $derived(store.snapshot.metrics);
  const surfaces: Surface[] = ["code", "docs", "agentContext", "ci"];

  function heat(score: number): string {
    const alpha = 0.15 + (1 - score / 100) * 0.55;
    return `background: rgba(227, 106, 93, ${alpha})`;
  }
</script>

<svelte:head><title>Overview · Evergreener</title></svelte:head>

<section data-testid="dashboard">
  <div class="page-head">
    <div>
      <h2>Overview</h2>
      <p class="lede">Mechanical checks are verifiable. Judgment findings stay out of the totals until the skeptic confirms them.</p>
    </div>
  </div>

  <div class="heatmap" data-testid="heatmap">
    {#each surfaces as surface (surface)}
      <a class="heat" href={"/findings?surface=" + surface} style={heat(metrics.surfaces[surface])}>
        <span>{surfaceLabel(surface)}</span>
        <strong data-testid={"heat-" + surface}>{metrics.surfaces[surface]}</strong>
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
        <tr><th>Repo</th><th>Docs</th><th>Agent</th><th>CI</th><th>Code</th><th>Status</th></tr>
      </thead>
      <tbody>
        {#each store.snapshot.repos as repo (repo.name)}
          <tr>
            <td><a href={"/findings?repo=" + encodeURIComponent(repo.name)}>{repo.name}</a></td>
            <td>{repo.surfaces.docs}</td>
            <td>{repo.surfaces.agentContext}</td>
            <td>{repo.surfaces.ci}</td>
            <td>{repo.surfaces.code}</td>
            <td>{repo.status}</td>
          </tr>
        {:else}
          <tr><td colspan="6">No runs in this folder yet. Open Sweep to scan a repo, or keep the demo fixture.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
