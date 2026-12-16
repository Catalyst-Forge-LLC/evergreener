<script lang="ts">
  import { page } from "$app/state";
  import { setContext, untrack } from "svelte";
  import "@fontsource/ibm-plex-sans/latin-400.css";
  import "@fontsource/ibm-plex-sans/latin-500.css";
  import "@fontsource/ibm-plex-sans/latin-600.css";
  import "@fontsource/ibm-plex-mono/latin-400.css";
  import "../app.css";
  import { formatWhen } from "#lib/format";
  import { createSweepStore } from "#lib/sweep-store.svelte";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: import("svelte").Snippet } = $props();
  const store = createSweepStore(untrack(() => data.snapshot));
  setContext("sweep", store);

  let draft = $state(untrack(() => data.snapshot.runsDir));
  let switchError = $state("");

  $effect(() => {
    if (store.paused) return;
    const id = setInterval(() => {
      void store.refresh();
    }, 2500);
    return () => clearInterval(id);
  });

  const sourceLabel = $derived(store.snapshot.demo ? "demo" : store.snapshot.source);

  function current(href: string): "page" | undefined {
    return page.url.pathname === href ? "page" : undefined;
  }

  async function applyRuns(event: SubmitEvent) {
    event.preventDefault();
    switchError = "";
    try {
      await store.setRunsDir(draft.trim());
      draft = store.snapshot.runsDir;
    } catch (err) {
      switchError = err instanceof Error ? err.message : "Could not switch runs directory";
    }
  }

  async function resetRuns() {
    switchError = "";
    try {
      await store.setRunsDir(null);
      draft = store.snapshot.runsDir;
    } catch (err) {
      switchError = err instanceof Error ? err.message : "Could not reset runs directory";
    }
  }
</script>

<div class="shell">
  <header class="appbar">
    <a class="brand" href="/" aria-label="Evergreener overview">
      <svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M16 5c2 4 2 7 0 10 3-1 6-1 8 1-4 1-6 4-6 8-2-3-5-5-9-5 3-2 5-5 7-14z" fill="#7dcea0" />
      </svg>
      <span>
        <h1>Evergreener</h1>
        <p>local freshness scanner</p>
      </span>
    </a>
    <nav>
      <a href="/" aria-current={current("/")}>Overview</a>
      <a href="/findings" aria-current={current("/findings")}>Findings</a>
      <a href="/sweep" aria-current={current("/sweep")}>Sweep</a>
    </nav>
    <div class="appbar-side">
      <div class="status-badge" class:active={store.snapshot.active} data-testid="status-badge">
        <span class="dot"></span>
        <strong>{store.snapshot.statusText}</strong>
      </div>
      <button type="button" class="ghost" onclick={() => (store.paused = !store.paused)} data-testid="pause-refresh">
        {store.paused ? "Resume" : "Pause"}
      </button>
    </div>
  </header>

  <form class="subbar" onsubmit={applyRuns}>
    <span class="chip" class:demo={store.snapshot.demo}>{sourceLabel}</span>
    <div class="runs-form">
      <label class="grow">
        <span class="sr-only">Runs directory</span>
        <input name="runsDir" bind:value={draft} spellcheck="false" autocomplete="off" aria-label="Runs directory" data-testid="runs-dir" />
      </label>
      <button type="submit">Use</button>
      <button type="button" class="ghost" onclick={resetRuns}>Default</button>
    </div>
    <span class="quiet">{formatWhen(store.snapshot.refreshedAt)}</span>
  </form>
  {#if switchError}<p class="banner">{switchError}</p>{/if}
  {#if store.error}<p class="banner">{store.error}</p>{/if}
  {#if store.snapshot.warning}<p class="banner">{store.snapshot.warning}</p>{/if}

  {@render children()}
</div>
