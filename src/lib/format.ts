export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

export function formatConfidence(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(2);
}

export function surfaceLabel(surface: string): string {
  if (surface === "agentContext" || surface === "agents") return "agents";
  if (surface === "ci") return "runtime";
  return surface;
}
