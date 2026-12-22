import path from "node:path";
import type { Finding, Snapshot, SourcePreview } from "#lib/types";
import { isDemoDir, resolveRunsDir } from "./config";
import { tailFile } from "./log";
import { loadFindings, loadOverview } from "./runs";
import { readSourcePreview } from "./source";
import { uiSweepState } from "./sweep-manager";

export function buildSnapshot(): Snapshot {
  const resolved = resolveRunsDir();
  const loaded = loadOverview(resolved.dir);
  const ui = uiSweepState();
  const active = loaded.active || ui.running;
  return {
    runsDir: resolved.dir,
    source: resolved.source,
    demo: isDemoDir(resolved.dir),
    warning: resolved.missing ? `Runs directory does not exist: ${resolved.dir}` : loaded.warning,
    refreshedAt: new Date().toISOString(),
    statusText: ui.running ? `UI scan running · ${ui.mode ?? "scan"}` : loaded.statusText,
    active,
    metrics: loaded.metrics,
    repos: loaded.repos,
    findings: loaded.findings,
    log: {
      overnight: tailFile(path.join(resolved.dir, "overnight.log")),
      ui: ui.lines,
    },
    uiSweep: {
      running: ui.running,
      mode: ui.mode,
      startedAt: ui.startedAt,
      pid: ui.pid,
      target: ui.target,
      exitCode: ui.exitCode,
    },
  };
}

export function loadSnapshotFindings(): Finding[] {
  return loadFindings(resolveRunsDir().dir);
}

export function previewFinding(repo: string, file: string, lines: string): SourcePreview {
  const loaded = loadOverview(resolveRunsDir().dir);
  const row = loaded.repos.find((item) => item.name === repo);
  if (!row) return { available: false, reason: "Repo is not in this runs directory." };
  return readSourcePreview(row.repoRoot, file, lines);
}
