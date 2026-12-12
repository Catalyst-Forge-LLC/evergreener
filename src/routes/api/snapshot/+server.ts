import { json } from "#lib/server/http";
import { buildSnapshot } from "#lib/server/snapshot";

export function GET() {
  return json(buildSnapshot());
}
