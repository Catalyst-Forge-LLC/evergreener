import type { Finding, PassName, Severity, TriageStatus, Verdict } from "./types";

export const SEVERITIES: Severity[] = ["high", "medium", "low", "info"];
export const TRIAGE_STATUSES: TriageStatus[] = ["open", "refreshed", "still-current", "wontfix"];
export const SURFACES: PassName[] = ["deps", "runtime", "code", "data", "docs", "agents", "media", "governance"];
export const VERDICTS: Array<Verdict | "all"> = ["confirmed", "uncertain", "rejected", "unverified", "all"];

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };

export function compareFindings(a: Finding, b: Finding): number {
  return (
    RANK[a.severity] - RANK[b.severity] ||
    b.confidence - a.confidence ||
    a.file.localeCompare(b.file) ||
    a.title.localeCompare(b.title)
  );
}

export function refreshPrompt(finding: Finding): string {
  return [
    `Update ${finding.file} (line ${finding.lines}) in ${finding.repo}.`,
    finding.title,
    `Check: ${finding.check} · ${finding.lane} · ${finding.surface}`,
    `Evidence: ${finding.evidence}`,
    `Suggested update: ${finding.suggestedUpdate || "Refresh the stale text so it matches the repo today."}`,
  ].join("\n");
}
