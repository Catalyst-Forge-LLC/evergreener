import type { Snapshot } from "#lib/types";

export function createSweepStore(initial: Snapshot) {
  let snapshot = $state(initial);
  let paused = $state(false);
  let error = $state<string | null>(null);
  let refreshing = false;

  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const res = await fetch("/api/snapshot");
      if (!res.ok) throw new Error("refresh failed (" + res.status + ")");
      snapshot = (await res.json()) as Snapshot;
      error = null;
    } catch (err) {
      error = err instanceof Error ? err.message : "Live refresh failed.";
    } finally {
      refreshing = false;
    }
  }

  async function setRunsDir(runsDir: string | null) {
    const res = await fetch("/api/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runsDir }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(body.error || "Could not switch runs directory");
    await refresh();
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get paused() {
      return paused;
    },
    set paused(value: boolean) {
      paused = value;
    },
    get error() {
      return error;
    },
    refresh,
    setRunsDir,
  };
}

export type SweepStore = ReturnType<typeof createSweepStore>;
