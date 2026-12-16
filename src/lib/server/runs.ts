import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Finding, Lane, Metrics, PassName, RepoRow, Severity, SeverityCounts, Surface, SurfaceScores, TriageState, Verdict } from "#lib/types";
import { readTriage, type TriageFile } from "./triage";

export interface LoadedRuns {
  warning: string | null;
  statusText: string;
  active: boolean;
  metrics: Metrics;
  repos: RepoRow[];
  findings: Finding[];
}

const cache = new Map<string, { sig: string; loaded: LoadedRuns }>();

function emptyCounts(): SeverityCounts {
  return { high: 0, medium: 0, low: 0 };
}

const PASSES: PassName[] = ["deps", "runtime", "code", "data", "docs", "agents", "media", "governance"];

function emptySurfaces(): SurfaceScores {
  return { deps: null, runtime: null, code: null, data: null, docs: null, agents: null, media: null, governance: null };
}

function asSeverity(value: unknown): Severity {
  const text = String(value ?? "").toLowerCase();
  if (text === "high" || text === "medium" || text === "low" || text === "info") return text;
  return "low";
}

function asSurface(value: unknown): Surface {
  const text = String(value ?? "");
  if (text === "agentContext") return "agents";
  if (text === "ci") return "runtime";
  if ((PASSES as string[]).includes(text)) return text as Surface;
  return "code";
}

function asLane(value: unknown): Lane {
  if (value === "judgment" || value === "advisory" || value === "mechanical" || value === "visibility") return value;
  return "mechanical";
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function findingId(repo: string, file: string, lines: string, title: string): string {
  return crypto.createHash("sha1").update(`${repo}\0${file}\0${lines}\0${title}`).digest("hex").slice(0, 16);
}

function verdictOf(raw: Record<string, unknown>, lane: Lane): Verdict {
  const verification = raw.verification;
  if (verification && typeof verification === "object") {
    const verdict = String((verification as Record<string, unknown>).verdict ?? "");
    if (verdict === "confirmed" || verdict === "uncertain" || verdict === "rejected") return verdict;
  }
  return lane === "mechanical" || lane === "visibility" ? "confirmed" : "unverified";
}

function findingsFromFile(repo: string, repoRoot: string | null, record: Record<string, unknown>, triage: TriageFile): Finding[] {
  const file = typeof record.file === "string" ? record.file : "";
  if (!file || !Array.isArray(record.findings)) return [];
  const out: Finding[] = [];
  for (const item of record.findings) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const lane = asLane(raw.lane);
    const lines = String(raw.lines ?? "1");
    const title = String(raw.title ?? "").trim() || "(untitled)";
    const id = findingId(repo, file, lines, title);
    const saved = triage.items[id];
    const triageState: TriageState = { status: saved?.status ?? "open", note: saved?.note ?? "" };
    const age = Number(raw.age_days);
    out.push({
      id,
      repo,
      repoRoot,
      file,
      lines,
      title,
      evidence: String(raw.evidence ?? ""),
      suggestedUpdate: String(raw.suggested_update ?? ""),
      check: String(raw.check ?? ""),
      lane,
      surface: asSurface(raw.surface ?? record.surface),
      severity: asSeverity(raw.severity),
      confidence: Number.isFinite(Number(raw.confidence)) ? Number(raw.confidence) : 1,
      ageDays: Number.isFinite(age) ? age : null,
      verdict: verdictOf(raw, lane),
      triage: triageState,
      advisorySeverity: typeof raw.advisory_severity === "string" ? raw.advisory_severity : null,
      scope: typeof raw.scope === "string" ? raw.scope : null,
    });
  }
  return out;
}

function addCounts(target: SeverityCounts, source: SeverityCounts) {
  target.high += source.high;
  target.medium += source.medium;
  target.low += source.low;
}

function scoreValue(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
}

function scoresFrom(raw: unknown): SurfaceScores {
  const base = emptySurfaces();
  if (!raw || typeof raw !== "object") return base;
  const record = raw as Record<string, unknown>;
  for (const pass of PASSES) base[pass] = scoreValue(record[pass]);
  if (base.agents == null) base.agents = scoreValue(record.agentContext);
  if (base.runtime == null) base.runtime = scoreValue(record.ci);
  return base;
}

export function invalidateRuns(dir?: string) {
  if (dir) cache.delete(path.resolve(dir));
  else cache.clear();
}

export function loadRuns(dir: string): LoadedRuns {
  const abs = path.resolve(dir);
  const sig = directorySignature(abs);
  const hit = cache.get(abs);
  if (hit && hit.sig === sig) return hit.loaded;
  const loaded = readRuns(abs);
  cache.set(abs, { sig, loaded });
  return loaded;
}

function directorySignature(dir: string): string {
  if (!fs.existsSync(dir)) return "missing";
  const parts = [String(fs.statSync(dir).mtimeMs)];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      parts.push(name + ":" + stat.mtimeMs + ":" + stat.size);
    } catch {
      /* skip */
    }
  }
  return parts.join("|");
}

function readRuns(dir: string): LoadedRuns {
  const empty: LoadedRuns = {
    warning: fs.existsSync(dir) ? null : `Runs directory does not exist: ${dir}`,
    statusText: "idle",
    active: false,
    metrics: {
      reposScanned: 0,
      reposTotal: 0,
      filesScanned: 0,
      mechanical: emptyCounts(),
      confirmed: emptyCounts(),
      uncertain: 0,
      rejected: 0,
      surfaces: emptySurfaces(),
    },
    repos: [],
    findings: [],
  };
  if (!fs.existsSync(dir)) return empty;
  const triage = readTriage(dir);
  let statusText = "idle";
  try {
    const summary = fs.readFileSync(path.join(dir, "SUMMARY.md"), "utf8");
    const match = summary.match(/^- Status:\s+\*\*(.+?)\*\*/m);
    if (match) statusText = match[1];
  } catch {
    /* no workspace summary */
  }
  const repos: RepoRow[] = [];
  const findings: Finding[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const repoDir = path.join(dir, entry.name);
    const summary = readJson(path.join(repoDir, "summary.json"));
    const repoRoot = typeof summary?.repoRoot === "string" ? summary.repoRoot : null;
    const filesDir = path.join(repoDir, "files");
    if (fs.existsSync(filesDir)) {
      for (const name of fs.readdirSync(filesDir)) {
        if (!name.endsWith(".json")) continue;
        const record = readJson(path.join(filesDir, name));
        if (record) findings.push(...findingsFromFile(entry.name, repoRoot, record, triage));
      }
    }
    const repoFindings = findings.filter((item) => item.repo === entry.name);
    repos.push({
      name: entry.name,
      repoRoot,
      model: typeof summary?.model === "string" ? summary.model : null,
      generatedAt: typeof summary?.generated_at === "string" ? summary.generated_at : null,
      eligible: Number(summary?.eligible) || 0,
      mechanical: countLane(repoFindings, "mechanical"),
      confirmed: countVerdict(repoFindings, "confirmed"),
      uncertain: repoFindings.filter((item) => item.verdict === "uncertain").length,
      rejected: repoFindings.filter((item) => item.verdict === "rejected").length,
      surfaces: scoresFrom(summary?.surfaces),
      status: summary ? "scanned" : "empty",
      label: typeof (summary?.run as { label?: unknown } | undefined)?.label === "string" ? String((summary?.run as { label: string }).label) : null,
      advisoriesChecked: advisoryChecked(summary?.advisories),
      advisoryTotal: advisoryTotal(summary?.advisories),
    });
  }
  const metrics = empty.metrics;
  metrics.reposTotal = repos.length;
  metrics.reposScanned = repos.filter((repo) => repo.status === "scanned").length;
  metrics.filesScanned = repos.reduce((sum, repo) => sum + repo.eligible, 0);
  metrics.uncertain = repos.reduce((sum, repo) => sum + repo.uncertain, 0);
  metrics.rejected = repos.reduce((sum, repo) => sum + repo.rejected, 0);
  for (const repo of repos) {
    addCounts(metrics.mechanical, repo.mechanical);
    addCounts(metrics.confirmed, repo.confirmed);
  }
  if (repos.length === 1) metrics.surfaces = repos[0].surfaces;
  else if (repos.length > 1) {
    metrics.surfaces = emptySurfaces();
    for (const key of PASSES) {
      const nums = repos.map((repo) => repo.surfaces[key]).filter((score): score is number => score != null);
      metrics.surfaces[key] = nums.length === repos.length ? Math.round(nums.reduce((sum, score) => sum + score, 0) / nums.length) : null;
    }
  }
  return {
    warning: null,
    statusText,
    active: /running/i.test(statusText),
    metrics,
    repos,
    findings,
  };
}

function advisoryChecked(raw: unknown): boolean | "partial" | null {
  if (!raw || typeof raw !== "object") return null;
  const checked = (raw as { checked?: unknown }).checked;
  if (checked === true || checked === false || checked === "partial") return checked;
  return null;
}

function advisoryTotal(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const total = Number((raw as { counts?: { total?: unknown } }).counts?.total);
  return Number.isFinite(total) ? total : null;
}

function countLane(findings: Finding[], lane: Finding["lane"]): SeverityCounts {
  const counts = emptyCounts();
  for (const finding of findings) {
    if (finding.severity === "info") continue;
    if (finding.lane === lane && (lane === "mechanical" || finding.verdict === "confirmed")) counts[finding.severity] += 1;
  }
  return counts;
}

function countVerdict(findings: Finding[], verdict: Finding["verdict"]): SeverityCounts {
  const counts = emptyCounts();
  for (const finding of findings) {
    if (finding.severity === "info") continue;
    if (finding.lane === "judgment" && finding.verdict === verdict) counts[finding.severity] += 1;
  }
  return counts;
}
