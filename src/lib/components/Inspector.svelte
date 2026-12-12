<script lang="ts">
  import { formatConfidence, surfaceLabel } from "#lib/format";
  import { refreshPrompt, TRIAGE_STATUSES } from "#lib/findings";
  import type { Finding, SourcePreview, TriageStatus } from "#lib/types";

  let { finding }: { finding: Finding } = $props();
  let preview = $state<SourcePreview | null>(null);
  let note = $state("");
  let copyState = $state("");
  let fallbackPrompt = $state("");
  let triageError = $state("");

  $effect(() => {
    note = finding.triage.note;
    preview = null;
    const params = new URLSearchParams({ repo: finding.repo, file: finding.file, lines: finding.lines });
    void fetch("/api/source?" + params.toString())
      .then(async (res) => {
        if (!res.ok) throw new Error("source preview failed");
        preview = (await res.json()) as SourcePreview;
      })
      .catch(() => {
        preview = { available: false, reason: "Source preview failed." };
      });
  });

  async function copyPrompt() {
    const text = refreshPrompt(finding);
    try {
      await navigator.clipboard.writeText(text);
      fallbackPrompt = "";
      copyState = "Copied";
    } catch {
      fallbackPrompt = text;
      copyState = "Clipboard blocked. Select the prompt below.";
    }
  }

  async function save(status: TriageStatus) {
    triageError = "";
    const res = await fetch("/api/triage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: finding.id, status, note }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      triageError = body.error || "Could not save triage";
    }
  }
</script>

<aside class="inspector" data-testid="inspector">
  <h3>{finding.title}</h3>
  <p class="quiet">{finding.repo} · {finding.file}:{finding.lines} · {finding.check} · {surfaceLabel(finding.surface)} · {formatConfidence(finding.confidence)}</p>
  <p>{finding.evidence}</p>
  {#if finding.suggestedUpdate}<p><strong>Suggested update.</strong> {finding.suggestedUpdate}</p>{/if}
  <p>
    <button type="button" class="primary" onclick={copyPrompt} data-testid="copy-prompt">Copy refresh prompt</button>
    {#if copyState}<span class="quiet">{copyState}</span>{/if}
  </p>
  {#if fallbackPrompt}
    <textarea readonly rows="6" data-testid="refresh-prompt">{fallbackPrompt}</textarea>
  {/if}
  {#if preview?.available}
    <pre>{#each preview.lines ?? [] as line (line.n)}<span class:hit={line.hit}>{line.n}: {line.text + "\n"}</span>{/each}</pre>
  {:else if preview}
    <p class="quiet">{preview.reason}</p>
  {/if}
  <label>
    Note
    <textarea bind:value={note} rows="3"></textarea>
  </label>
  <div class="toolbar">
    {#each TRIAGE_STATUSES as status (status)}
      <button type="button" class:primary={finding.triage.status === status} onclick={() => save(status)}>{status}</button>
    {/each}
  </div>
  {#if triageError}<p class="banner">{triageError}</p>{/if}
</aside>
