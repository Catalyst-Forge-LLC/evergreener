import { json } from "#lib/server/http";
import { previewFinding } from "#lib/server/snapshot";

export function GET({ url }: { url: URL }) {
  const repo = url.searchParams.get("repo") ?? "";
  const file = url.searchParams.get("file") ?? "";
  const lines = url.searchParams.get("lines") ?? "";
  if (!repo || !file) return json({ available: false, reason: "Missing repo or file." }, 400);
  return json(previewFinding(repo, file, lines));
}
