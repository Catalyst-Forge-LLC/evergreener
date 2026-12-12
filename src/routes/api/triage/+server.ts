import { resolveRunsDir } from "#lib/server/config";
import { json } from "#lib/server/http";
import { invalidateRuns } from "#lib/server/runs";
import { setTriage } from "#lib/server/triage";

export async function POST({ request }: { request: Request }) {
  const body = (await request.json().catch(() => null)) as { id?: unknown; status?: unknown; note?: unknown } | null;
  if (!body || typeof body.id !== "string") return json({ error: "Missing finding id" }, 400);
  try {
    const { dir } = resolveRunsDir();
    const entry = setTriage(dir, body.id, String(body.status ?? ""), String(body.note ?? ""));
    invalidateRuns(dir);
    return json({ ok: true, triage: { status: entry.status, note: entry.note } });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Could not save triage" }, 400);
  }
}
