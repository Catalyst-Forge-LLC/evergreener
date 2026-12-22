import { json } from "#lib/server/http";
import { loadSnapshotFindings } from "#lib/server/snapshot";

export function GET() {
  return json({ findings: loadSnapshotFindings() });
}
