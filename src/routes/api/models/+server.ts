import { discoverModels } from "../../../../engine/ollanet-bridge.mjs";
import { json } from "#lib/server/http";

export async function GET() {
  const found = await discoverModels();
  return json(found);
}
