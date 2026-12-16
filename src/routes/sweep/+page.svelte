<script lang="ts">
  import { getContext } from "svelte";
  import type { ModelServer } from "#lib/types";
  import type { SweepStore } from "#lib/sweep-store.svelte";

  const store = getContext<SweepStore>("sweep");
  let mode = $state<"repo" | "workspace">("repo");
  let target = $state("");
  let level = $state("");
  let passes = $state("");
  let endpoint = $state("");
  let model = $state("");
  let host = $state("");
  let network = $state(false);
  let servers = $state<ModelServer[]>([]);
  let modelNote = $state("Looking for local models…");
  let formError = $state("");

  $effect(() => {
    void fetch("/api/models")
      .then(async (res) => {
        if (!res.ok) throw new Error("model list failed (" + res.status + ")");
        return res.json() as Promise<{ available: boolean; servers: ModelServer[]; error: string | null }>;
      })
      .then((body) => {
        servers = body.servers ?? [];
        modelNote = body.available ? `${servers.length} host${servers.length === 1 ? "" : "s"}` : body.error || "ollanet is not installed. Pass an endpoint instead.";
      })
      .catch((err: unknown) => {
        modelNote = err instanceof Error ? err.message : "Could not list models.";
      });
  });

  function applyServer(event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    const server = servers.find((item) => item.endpoint === value);
    if (!server) return;
    endpoint = server.endpoint;
    host = server.hostname;
    if (!model && server.models[0]) model = server.models[0];
  }

  async function start(event: SubmitEvent) {
    event.preventDefault();
    formError = "";
    const res = await fetch("/api/sweep", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode, target, level, passes, endpoint, model, host, network }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) formError = body.error || "Could not start the scan";
    else await store.refresh();
  }

  async function stopScan() {
    await fetch("/api/sweep", { method: "DELETE" });
    await store.refresh();
  }
</script>

<svelte:head><title>Sweep · Evergreener</title></svelte:head>

<section data-testid="sweep">
  <div class="page-head">
    <div>
      <h2>Sweep</h2>
      <p class="lede">Leave level on Default for Level 2, which falls back to Level 1 when no model is found. An explicit level does not fall back. The scan does not write inside the target repo.</p>
    </div>
  </div>
  <form class="form-grid" onsubmit={start}>
    <label>Mode
      <select bind:value={mode}><option value="repo">One repo</option><option value="workspace">Workspace (`evergreen-all`)</option></select>
    </label>
    <label>Path
      <input bind:value={target} required placeholder="Z:\workspace\example" data-testid="sweep-target" />
    </label>
    <label>Level
      <select bind:value={level} data-testid="sweep-level">
        <option value="">Default (Level 2)</option>
        <option value="1">1 offline</option>
        <option value="2">2 targeted</option>
        <option value="3">3 audit</option>
        <option value="4">4 architecture</option>
      </select>
    </label>
    <label>Passes
      <input bind:value={passes} placeholder="all, or deps,docs" data-testid="sweep-passes" />
    </label>
    <label>Host from ollanet
      <select onchange={applyServer}>
        <option value="">Manual endpoint</option>
        {#each servers as server (server.endpoint)}
          <option value={server.endpoint}>{server.hostname} · {server.models[0] ?? "no model"}</option>
        {/each}
      </select>
    </label>
    <p class="quiet" data-testid="model-note">{modelNote}</p>
    <label>Endpoint <input bind:value={endpoint} placeholder="http://127.0.0.1:8000/v1" /></label>
    <label>Model <input bind:value={model} /></label>
    <label><input type="checkbox" bind:checked={network} /> Include network checks</label>
    <div class="toolbar">
      <button class="primary" type="submit" disabled={store.snapshot.uiSweep.running}>Start</button>
      <button type="button" onclick={stopScan} disabled={!store.snapshot.uiSweep.running}>Stop</button>
    </div>
  </form>
  {#if formError}<p class="banner">{formError}</p>{/if}
  {#if store.snapshot.log.ui.length}
    <pre class="log" data-testid="sweep-log">{store.snapshot.log.ui.join("\n")}</pre>
  {/if}
</section>
