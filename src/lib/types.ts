export type Severity = "high" | "medium" | "low";
export type Lane = "mechanical" | "judgment";
export type Surface = "code" | "docs" | "agentContext" | "ci";
export type Verdict = "confirmed" | "uncertain" | "rejected" | "unverified";
export type TriageStatus = "open" | "refreshed" | "still-current" | "wontfix";
export type RunsSource = "override" | "env" | "default" | "demo";

export interface SeverityCounts {
  high: number;
  medium: number;
  low: number;
}

export interface SurfaceScores {
  code: number;
  docs: number;
  agentContext: number;
  ci: number;
}

export interface TriageState {
  status: TriageStatus;
  note: string;
}

export interface Finding {
  id: string;
  repo: string;
  repoRoot: string | null;
  file: string;
  lines: string;
  title: string;
  evidence: string;
  suggestedUpdate: string;
  check: string;
  lane: Lane;
  surface: Surface;
  severity: Severity;
  confidence: number;
  ageDays: number | null;
  verdict: Verdict;
  triage: TriageState;
}

export interface RepoRow {
  name: string;
  repoRoot: string | null;
  model: string | null;
  generatedAt: string | null;
  eligible: number;
  mechanical: SeverityCounts;
  confirmed: SeverityCounts;
  uncertain: number;
  rejected: number;
  surfaces: SurfaceScores;
  status: string;
}

export interface Metrics {
  reposScanned: number;
  reposTotal: number;
  filesScanned: number;
  mechanical: SeverityCounts;
  confirmed: SeverityCounts;
  uncertain: number;
  rejected: number;
  surfaces: SurfaceScores;
}

export interface UiSweepState {
  running: boolean;
  mode: "repo" | "workspace" | null;
  startedAt: string | null;
  pid: number | null;
  target: string | null;
  exitCode: number | null;
}

export interface Snapshot {
  runsDir: string;
  source: RunsSource;
  demo: boolean;
  warning: string | null;
  refreshedAt: string;
  statusText: string;
  active: boolean;
  metrics: Metrics;
  repos: RepoRow[];
  findings: Finding[];
  log: { overnight: string[]; ui: string[] };
  uiSweep: UiSweepState;
}

export interface SourceLine {
  n: number;
  text: string;
  hit: boolean;
}

export interface SourcePreview {
  available: boolean;
  reason?: string;
  file?: string;
  lines?: SourceLine[];
}

export interface ModelServer {
  hostname: string;
  endpoint: string;
  backend: string;
  self: boolean;
  models: string[];
}
