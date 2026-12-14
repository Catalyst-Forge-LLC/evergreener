import { resolveRunsDir } from "#lib/server/config";
import { json } from "#lib/server/http";
import { SweepError } from "#lib/server/sweep-args";
import { startUiSweep, stopUiSweep, uiSweepState } from "#lib/server/sweep-manager";

export function GET() {
  return json(uiSweepState());
}

export async function POST({ request }: { request: Request }) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "Missing body" }, 400);
  try {
    const state = startUiSweep({
      mode: body.mode === "workspace" ? "workspace" : "repo",
      target: String(body.target ?? ""),
      level: String(body.level ?? ""),
      passes: String(body.passes ?? ""),
      endpoint: String(body.endpoint ?? ""),
      model: String(body.model ?? ""),
      host: String(body.host ?? ""),
      network: body.network === true,
      runsDir: resolveRunsDir().dir,
    });
    return json(state);
  } catch (err) {
    const status = err instanceof SweepError ? err.status : 400;
    return json({ error: err instanceof Error ? err.message : "Could not start the scan" }, status);
  }
}

export function DELETE() {
  return json(stopUiSweep());
}
