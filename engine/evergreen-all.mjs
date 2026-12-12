#!/usr/bin/env node
// Two-pass workspace scan. Writes outside each target repo.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const evergreen = path.join(here, "evergreen.mjs");

function usage(message) {
  if (message) console.error("error: " + message);
  console.error("usage: evergreen-all --workspace <dir> [--runs <dir>] [--resume] [--plan] [--checks mechanical|judgment|all] [--endpoint <url>] [--host <target>] [--model <name>] [--network] [--fail-on high|medium|low]");
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { workspace: null, runs: null, resume: false, plan: false, checks: "mechanical", extra: [] };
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
    else if (arg === "--checks") opts.checks = next();
    else if (arg === "--help" || arg === "-h") usage();
    else opts.extra.push(arg);
  }
  if (!opts.workspace) usage("missing --workspace");
  if (!["mechanical", "judgment", "all"].includes(opts.checks)) usage("--checks must be mechanical, judgment, or all");
  return opts;
}

function findRepos(workspace) {
  const repos = [];
  const consider = (dir) => {
    if (fs.existsSync(path.join(dir, ".git"))) repos.push(dir);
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
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "runs" || entry.name.startsWith(".")) continue;
    consider(path.join(workspace, entry.name));
  }
  return repos;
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
    maxBuffer: 8 * 1024 * 1024,
  });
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
  const plans = [];
  for (const repo of repos) {
    const probe = runEvergreen([repo, "--dry-run", "--checks", "mechanical"]);
    if (probe.status !== 0) {
      console.error(probe.stderr || probe.stdout);
      continue;
    }
    const line = probe.stdout.trim().split("\n").pop();
    const summary = JSON.parse(line);
    plans.push({ repo, name: path.basename(repo), eligible: summary.eligible?.length ?? 0, bytes: summary.bytes ?? 0 });
    console.log(`${path.basename(repo)}  ${summary.eligible?.length ?? 0} files  ${summary.bytes ?? 0} bytes`);
  }
  if (opts.plan) return;
  lock(runs);
  fs.writeFileSync(path.join(runs, "SUMMARY.md"), `# Evergreen workspace\n\n- Status: **running**\n- Repos: ${plans.length}\n`);
  for (const plan of plans.sort((a, b) => a.bytes - b.bytes)) {
    const args = [plan.repo, "--checks", opts.checks, "--out", path.join(runs, plan.name)];
    if (opts.resume) args.push("--resume");
    args.push(...opts.extra);
    const result = runEvergreen(args);
    process.stdout.write(result.stdout || "");
    process.stderr.write(result.stderr || "");
    if (result.status === 3) process.exit(3);
  }
  const lines = ["# Evergreen workspace", "", "- Status: **scanned**", "", "| Repo | Files |", "| --- | --- |"];
  for (const plan of plans) lines.push(`| ${plan.name} | ${plan.eligible} |`);
  fs.writeFileSync(path.join(runs, "SUMMARY.md"), lines.join("\n") + "\n");
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invoked) main();
