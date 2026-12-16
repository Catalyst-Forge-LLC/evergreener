export type Severity = "high" | "medium" | "low" | "info";
export type Lane = "mechanical" | "judgment" | "advisory" | "visibility";
export type PassName = "deps" | "runtime" | "code" | "data" | "docs" | "agents" | "media" | "governance";
export type Surface = PassName;
export type Verdict = "confirmed" | "uncertain" | "rejected" | "unverified";
export type TriageStatus = "open" | "refreshed" | "still-current" | "wontfix";
export type RunsSource = "override" | "env" | "default" | "demo";

export interface SeverityCounts {
  high: number;
  medium: number;
  low: number;
}

export type SurfaceScores = Record<PassName, number | null>;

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
  advisorySeverity?: string | null;
  scope?: string | null;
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
  label: string | null;
  advisoriesChecked: boolean | "partial" | null;
  advisoryTotal: number | null;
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
