import { buildSnapshot } from "#lib/server/snapshot";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = () => {
  return { snapshot: buildSnapshot() };
};
