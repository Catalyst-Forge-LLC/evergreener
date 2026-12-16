#!/usr/bin/env node
// Workspace scan. Writes outside each target repo.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mergeWorkspace, workspaceLabel } from "./advisories.mjs";
import { lockfileNames } from "./lockfiles.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const evergreen = path.join(here, "evergreen.mjs");
const LOCKS = new Set(lockfileNames());
const SKIP_DIRS = new Set(["node_modules", ".git", "runs", "vendor", "third_party", "third-party", "bower_components"]);

function usage(message) {
  if (message) console.error("error: " + message);
  console.error("usage: evergreen-all --workspace <dir> [--runs <dir>] [--resume] [--plan] [--baseline <dir>] [--level <1-4|name>] [--pass <list>] [--network] [--going-public] [--history] [--include-fixtures] [--fail-on high|medium|low] [--fail-on-advisory <severity>]");
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { workspace: null, runs: null, resume: false, plan: false, baseline: null, extra: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) usage(arg + " needs a value");
      return argv[++i];
    };
    if (arg === "--workspace") opts.workspace = next();
    else if (arg === "--runs") opts.runs = next();
    else if (arg === "--resume") opts.resume = true;
    else if (arg === "--plan") opts.plan = true;
    else if (arg === "--baseline") opts.baseline = next();
    else if (arg === "--help" || arg === "-h") usage();
    else opts.extra.push(arg);
  }
  if (!opts.workspace) usage("missing --workspace");
  return opts;
}

function findRepos(workspace) {
  const repos = [];
  const consider = (dir) => {
    if (fs.existsSync(path.join(dir, ".git"))) repos.push(path.resolve(dir));
  };
  consider(workspace);
  let entries = [];
  try {
    entries = fs.readdirSync(workspace, { withFileTypes: true });
  } catch {
    return repos;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
    consider(path.join(workspace, entry.name));
  }
  return repos;
}

function relTo(workspace, abs) {
  return path.relative(workspace, abs).split(path.sep).join("/") || ".";
}

function listLockNames(dir, depth, maxDepth, acc, reason) {
  if (depth > maxDepth) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isFile() && LOCKS.has(entry.name)) acc.push({ path: path.join(dir, entry.name), reason });
    if (!entry.isDirectory()) continue;
    if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
    listLockNames(path.join(dir, entry.name), depth + 1, maxDepth, acc, reason);
  }
}

/** Names only. Does not read lockfile contents outside a scanned repo. */
export function unscopedLockfiles(workspace, scanned) {
  const scannedSet = new Set(scanned.map((dir) => path.resolve(dir)));
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 4) {
      if (fs.existsSync(path.join(dir, ".git"))) {
        const names = [];
        listLockNames(dir, 0, 1, names, "git repository below discovery depth");
        for (const item of names) found.push({ path: relTo(workspace, item.path), reason: item.reason });
      }
      return;
    }
    const abs = path.resolve(dir);
    if (scannedSet.has(abs)) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const isRepo = entries.some((entry) => entry.name === ".git");
    if (isRepo && depth > 0) {
      const names = [];
      listLockNames(dir, 0, 2, names, "git repository below discovery depth");
      for (const item of names) found.push({ path: relTo(workspace, item.path), reason: item.reason });
      return;
    }
    for (const entry of entries) {
      if (entry.isFile() && LOCKS.has(entry.name) && !isRepo) {
        found.push({ path: relTo(workspace, path.join(dir, entry.name)), reason: "not a git repository" });
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  };
  walk(workspace, 0);
  return found;
}

function lock(runs) {
  const file = path.join(runs, ".evergreen-all.lock");
  if (fs.existsSync(file)) {
    const pid = Number(fs.readFileSync(file, "utf8").trim());
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
        console.error("error: evergreen-all is already running as pid " + pid);
        process.exit(1);
      } catch {
        /* stale lock */
      }
    }
  }
  fs.mkdirSync(runs, { recursive: true });
  fs.writeFileSync(file, String(process.pid));
  const release = () => {
    try {
      if (fs.readFileSync(file, "utf8").trim() === String(process.pid)) fs.unlinkSync(file);
    } catch {
      /* already gone */
    }
  };
  process.on("exit", release);
  return release;
}

function runEvergreen(args) {
  return spawnSync(process.execPath, [evergreen, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    maxBuffer: 16 * 1024 * 1024,
  });
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function findingKeys(repoName, dir) {
  const keys = new Set();
  const filesDir = path.join(dir, "files");
  if (!fs.existsSync(filesDir)) return keys;
  for (const name of fs.readdirSync(filesDir)) {
    if (!name.endsWith(".json")) continue;
    const record = readJson(path.join(filesDir, name));
    for (const item of record?.findings || []) {
      if (item.lane === "judgment" || item.lane === "advisory") continue;
      keys.add([repoName, item.check, item.file, item.title].join("|"));
    }
  }
  return keys;
}

function rotateHistory(runs) {
  const current = path.join(runs, "advisories.json");
  if (!fs.existsSync(current)) return null;
  const previous = readJson(current);
  const hist = path.join(runs, ".history");
  fs.mkdirSync(hist, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.renameSync(current, path.join(hist, `advisories-${stamp}.json`));
  const old = fs.readdirSync(hist).filter((name) => name.startsWith("advisories-") && name.endsWith(".json")).sort();
  while (old.length > 12) fs.unlinkSync(path.join(hist, old.shift()));
  if (!previous || previous.checked === false || previous.run?.network === false) return null;
  return previous;
}

function loadBaseline(target, fallback) {
  if (!target) return fallback;
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) {
    console.error("error: baseline does not exist: " + abs);
    process.exit(2);
  }
  const stat = fs.statSync(abs);
  const file = stat.isDirectory() ? path.join(abs, "advisories.json") : abs;
  const json = readJson(file);
  if (!json || json.checked === false) return null;
  if (Array.isArray(json.advisories)) return { checked: true, items: json.advisories, queried_at: json.run?.generated_at, advisories: json.advisories };
  return json;
}

function writeSummary(runs, plans, rollup, findingDiff) {
  const lines = ["# Evergreen workspace", "", `- Status: **scanned**`, "", rollup.run.label, ""];
  if (rollup.changes?.new == null) lines.push("First run: no baseline, nothing to compare.", "");
  else lines.push(`Changes since ${String(rollup.changes.baseline).slice(0, 10)}: ${rollup.changes.new} new advisories, ${rollup.changes.resolved} resolved.`, "");
  lines.push("## Repos", "", "| Repo | Files | New findings | Resolved findings |", "| --- | --- | --- | --- |");
  for (const plan of plans) {
    const diff = findingDiff.get(plan.name) || { fresh: null, resolved: null };
    const fresh = diff.fresh == null ? "—" : String(diff.fresh);
    const resolved = diff.resolved == null ? "—" : String(diff.resolved);
    lines.push(`| ${plan.name} | ${plan.eligible} | ${fresh} | ${resolved} |`);
  }
  lines.push("", "## Advisories", "");
  if (!rollup.run.network) lines.push("Advisories not checked (`--network` not passed).", "");
  else if (rollup.changes?.new == null) lines.push("First run: no baseline, nothing to compare.", "");
  const rows = [...(rollup.advisories || []), ...(rollup.resolved || [])];
  if (!rows.length) lines.push("None.", "");
  else {
    lines.push("| Package | Version | Advisory | Severity | Scope | Repos | Change |", "| --- | --- | --- | --- | --- | --- | --- |");
    for (const row of rows) {
      lines.push(`| ${row.package} | ${row.installed_version} | ${row.advisory_id} | ${row.advisory_severity} | ${row.scope_worst || row.scope || ""} | ${row.repo_count || (row.repos || []).length || ""} | ${row.change || "current"} |`);
    }
  }
  if (rollup.not_scanned?.length) {
    lines.push("", "## Not scanned", "");
    for (const item of rollup.not_scanned) lines.push(`- \`${item.path}\` — ${item.reason}`);
  }
  fs.writeFileSync(path.join(runs, "SUMMARY.md"), lines.join("\n") + "\n");
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const workspace = path.resolve(opts.workspace);
  if (!fs.existsSync(workspace)) {
    console.error("error: workspace does not exist: " + workspace);
    process.exit(2);
  }
  const runs = path.resolve(opts.runs || path.join(process.cwd(), "runs"));
  const repos = findRepos(workspace);
  const outside = unscopedLockfiles(workspace, repos);
  const plans = [];
  for (const repo of repos) {
    const probe = runEvergreen([repo, "--dry-run", ...opts.extra]);
    if (probe.status !== 0) {
      console.error(probe.stderr || probe.stdout);
      continue;
    }
    const line = probe.stdout.trim().split("\n").pop();
    const summary = JSON.parse(line);
    plans.push({ repo, name: path.basename(repo), eligible: summary.eligible?.length ?? 0, bytes: summary.bytes ?? 0 });
    console.log(`${path.basename(repo)}  ${summary.eligible?.length ?? 0} files  ${summary.bytes ?? 0} bytes`);
  }
  if (outside.length) {
    console.log("not scanned:");
    for (const item of outside) console.log(`  ${item.path}  ${item.reason}`);
  }
  if (opts.plan) return;
  lock(runs);
  const network = opts.extra.includes("--network");
  const previous = rotateHistory(runs);
  const baseline = loadBaseline(opts.baseline, previous);
  const beforeKeys = new Map();
  for (const plan of plans) beforeKeys.set(plan.name, findingKeys(plan.name, path.join(runs, plan.name)));
  fs.writeFileSync(path.join(runs, "SUMMARY.md"), `# Evergreen workspace\n\n- Status: **running**\n- Repos: ${plans.length}\n`);
  let exitCode = 0;
  const repoBlocks = [];
  for (const plan of plans.slice().sort((a, b) => a.bytes - b.bytes)) {
    const args = [plan.repo, "--out", path.join(runs, plan.name)];
    if (opts.resume) args.push("--resume");
    args.push(...opts.extra);
    const result = runEvergreen(args);
    process.stdout.write(result.stdout || "");
    process.stderr.write(result.stderr || "");
    if (result.status === 3) process.exit(3);
    if (result.status === 4) exitCode = 4;
    else if (result.status && result.status !== 0 && exitCode !== 4) exitCode = result.status;
    const summary = readJson(path.join(runs, plan.name, "summary.json"));
    repoBlocks.push({
      repo: plan.name,
      errored: result.status !== 0 && result.status !== 4,
      advisories: summary?.advisories || { checked: false, items: [] },
    });
  }
  const findingDiff = new Map();
  const hadBaseline = [...beforeKeys.values()].some((set) => set.size) || Boolean(baseline);
  for (const plan of plans) {
    const after = findingKeys(plan.name, path.join(runs, plan.name));
    const before = beforeKeys.get(plan.name) || new Set();
    if (!hadBaseline && !before.size) {
      findingDiff.set(plan.name, { fresh: null, resolved: null });
      continue;
    }
    let fresh = 0;
    let resolved = 0;
    for (const key of after) if (!before.has(key)) fresh += 1;
    for (const key of before) if (!after.has(key)) resolved += 1;
    findingDiff.set(plan.name, { fresh, resolved });
  }
  const generatedAt = new Date().toISOString();
  const levelFlag = opts.extra.indexOf("--level");
  const level = levelFlag >= 0 ? Number(opts.extra[levelFlag + 1]) || opts.extra[levelFlag + 1] : 2;
  const rollup = mergeWorkspace(repoBlocks, { baseline, notScanned: outside, level, network, generatedAt });
  if (!rollup.run.label) rollup.run.label = workspaceLabel({ network, level, rows: rollup.advisories, changes: rollup.changes });
  const payload = {
    run: rollup.run,
    changes: rollup.changes,
    not_scanned: rollup.not_scanned,
    advisories: [...(rollup.advisories || []), ...(rollup.resolved || [])],
  };
  fs.mkdirSync(runs, { recursive: true });
  const tmp = path.join(runs, "advisories.json.tmp");
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2));
  fs.renameSync(tmp, path.join(runs, "advisories.json"));
  writeSummary(runs, plans, { ...rollup, advisories: payload.advisories.filter((item) => item.change !== "resolved" && item.change !== "not compared"), resolved: payload.advisories.filter((item) => item.change === "resolved" || item.change === "not compared") }, findingDiff);
  if (exitCode) process.exit(exitCode);
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invoked) main();
