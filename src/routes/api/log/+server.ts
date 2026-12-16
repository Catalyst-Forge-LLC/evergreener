import { json } from "#lib/server/http";
import { buildSnapshot } from "#lib/server/snapshot";

export function GET() {
  const snapshot = buildSnapshot();
  return json({ overnight: snapshot.log.overnight, ui: snapshot.log.ui, running: snapshot.uiSweep.running });
}
