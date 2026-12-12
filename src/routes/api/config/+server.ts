import { isDemoDir, resolveRunsDir, setRunsOverride } from "#lib/server/config";
import { json } from "#lib/server/http";
import { invalidateRuns } from "#lib/server/runs";

export function GET() {
  const resolved = resolveRunsDir();
  return json({ ...resolved, demo: isDemoDir(resolved.dir) });
}

export async function POST({ request }: { request: Request }) {
  const body = (await request.json().catch(() => null)) as { runsDir?: unknown } | null;
  if (!body || !("runsDir" in body) || (body.runsDir !== null && typeof body.runsDir !== "string")) {
    return json({ error: "runsDir must be a path or null" }, 400);
  }
  try {
    const previous = resolveRunsDir().dir;
    setRunsOverride(body.runsDir);
    invalidateRuns(previous);
    const next = resolveRunsDir();
    invalidateRuns(next.dir);
    return json({ ok: true, ...next, demo: isDemoDir(next.dir) });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Could not switch runs directory" }, 400);
  }
}
