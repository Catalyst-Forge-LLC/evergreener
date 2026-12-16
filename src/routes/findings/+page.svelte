<script lang="ts">
  import { getContext } from "svelte";
  import { page } from "$app/state";
  import Inspector from "#lib/components/Inspector.svelte";
  import { compareFindings } from "#lib/findings";
  import type { Finding } from "#lib/types";
  import type { SweepStore } from "#lib/sweep-store.svelte";

  const store = getContext<SweepStore>("sweep");
  let lane = $state(page.url.searchParams.get("lane") ?? "all");
  let surface = $state(page.url.searchParams.get("surface") ?? "all");
  let severity = $state(page.url.searchParams.get("severity") ?? "all");
  let verdict = $state(page.url.searchParams.get("verdict") ?? "all");
  let repo = $state(page.url.searchParams.get("repo") ?? "all");
  let q = $state("");
  let selected = $state<string | null>(null);

  const rows = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    return store.snapshot.findings
      .filter((finding) => (lane === "all" || finding.lane === lane) && (surface === "all" || finding.surface === surface) && (severity === "all" || finding.severity === severity) && (verdict === "all" || finding.verdict === verdict) && (repo === "all" || finding.repo === repo) && (!needle || `${finding.title} ${finding.evidence} ${finding.file}`.toLowerCase().includes(needle)))
      .sort(compareFindings);
  });

  const current = $derived(rows.find((finding) => finding.id === selected) ?? rows[0] ?? null);

  function choose(finding: Finding) {
    selected = finding.id;
  }
</script>

<svelte:head><title>Findings · Evergreener</title></svelte:head>

<section>
  <div class="page-head">
    <div>
      <h2>Findings</h2>
      <p class="lede">Filter by lane, surface, and age of the evidence. Copy a refresh prompt when you are ready to edit the repo yourself.</p>
    </div>
  </div>
  <div class="toolbar">
    <select bind:value={lane} aria-label="Lane"><option value="all">All lanes</option><option value="mechanical">Mechanical</option><option value="judgment">Judgment</option><option value="advisory">Advisory</option><option value="visibility">Visibility</option></select>
    <select bind:value={surface} aria-label="Pass"><option value="all">All passes</option><option>deps</option><option>runtime</option><option>code</option><option>data</option><option>docs</option><option>agents</option><option>media</option><option>governance</option></select>
    <select bind:value={severity} aria-label="Severity"><option value="all">All severities</option><option>high</option><option>medium</option><option>low</option><option>info</option></select>
    <select bind:value={verdict} aria-label="Verdict"><option value="all">All verdicts</option><option>confirmed</option><option>uncertain</option><option>rejected</option><option>unverified</option></select>
    <input type="search" placeholder="Filter text" bind:value={q} aria-label="Filter findings" />
    <span class="quiet">{rows.length} findings</span>
  </div>
  <div class="split">
    <div data-testid="finding-list">
      {#each rows as finding (finding.id)}
        <button type="button" class="finding" class:selected={current?.id === finding.id} onclick={() => choose(finding)}>
          <strong>{finding.title}</strong>
          <div class="quiet">{finding.advisorySeverity || finding.severity} · {finding.lane} · {finding.file}:{finding.lines}{finding.scope ? ` · ${finding.scope}` : ""}{finding.ageDays != null ? ` · ${finding.ageDays}d` : ""}</div>
        </button>
      {:else}
        <p>No findings match these filters.</p>
      {/each}
    </div>
    {#if current}
      {#key current.id}
        <Inspector finding={current} />
      {/key}
    {/if}
  </div>
</section>
