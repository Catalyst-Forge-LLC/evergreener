import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const dirs: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(() => resolve(null)))));
});

function gitRepo() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-"));
  dirs.push(parent);
  const repo = path.join(parent, "grove");
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.writeFileSync(path.join(repo, "package.json"), '{"engines":{"node":"18"}}\n');
  fs.writeFileSync(path.join(repo, "src", "app.ts"), "export const n = 1;\n");
  fs.writeFileSync(path.join(repo, ".env"), "SECRET=1\n");
  execFileSync("git", ["init"], { cwd: repo });
  execFileSync("git", ["add", "package.json", "src/app.ts"], { cwd: repo });
  return { parent, repo };
}

function runNode(args: string[]) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, args);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe("evergreen cli", () => {
  it("dry-runs without writing inside the repo and refuses an inside --out", () => {
    const { parent, repo } = gitRepo();
    const evergreen = path.resolve("engine/evergreen.mjs");
    const out = execFileSync(process.execPath, [evergreen, repo, "--level", "1", "--dry-run"], { encoding: "utf8" });
    const summary = JSON.parse(out.trim().split("\n").pop() ?? "{}") as { eligible: { path: string }[] };
    expect(summary.eligible.map((item) => item.path).sort()).toEqual(["package.json", "src/app.ts"]);
    expect(fs.existsSync(path.join(repo, "EVERGREEN.md"))).toBe(false);

    expect(() =>
      execFileSync(process.execPath, [evergreen, repo, "--level", "1", "--out", path.join(repo, "inside")], { encoding: "utf8" }),
    ).toThrow();

    const runs = path.join(parent, "runs");
    execFileSync(process.execPath, [evergreen, repo, "--level", "1", "--out", path.join(runs, "grove")], { encoding: "utf8" });
    const report = JSON.parse(fs.readFileSync(path.join(runs, "grove", "summary.json"), "utf8")) as { mechanical: { high: number } };
    expect(report.mechanical.high).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(runs, "grove", "EVERGREEN.md"))).toBe(true);
    expect(fs.existsSync(path.join(repo, "EVERGREEN.md"))).toBe(false);
  });

  it("plans a workspace with evergreen-all", () => {
    const { parent } = gitRepo();
    const plan = execFileSync(process.execPath, [path.resolve("engine/evergreen-all.mjs"), "--workspace", parent, "--plan", "--runs", path.join(parent, "runs")], {
      encoding: "utf8",
    });
    expect(plan).toContain("grove");
    expect(plan).toContain("2 files");
  });

  it("rejects --checks and records a Level 1 fallback when no model is found", () => {
    const { parent, repo } = gitRepo();
    const evergreen = path.resolve("engine/evergreen.mjs");
    const rejected = spawnSync(process.execPath, [evergreen, repo, "--checks", "mechanical"], { encoding: "utf8" });
    expect(rejected.status).toBe(2);
    expect(rejected.stderr).toMatch(/unknown option --checks/);

    const runs = path.join(parent, "runs");
    const env = { ...process.env, EVERGREEN_SKIP_OLLANET: "1" };
    const bare = spawnSync(process.execPath, [evergreen, repo, "--out", path.join(runs, "grove")], { encoding: "utf8", env });
    expect(bare.status).toBe(0);
    expect(bare.stderr).toContain("warning: no model found; ran Level 1 only");
    expect(bare.stderr).toContain("advisories: NOT CHECKED");
    const summary = JSON.parse(fs.readFileSync(path.join(runs, "grove", "summary.json"), "utf8")) as {
      surfaces: { data: number | null };
      run: { level: number; level_requested: number; level_source: string; fallback_reason: string; label: string };
      advisories: { checked: boolean; reason: string };
    };
    expect(summary.run.level).toBe(1);
    expect(summary.run.level_requested).toBe(2);
    expect(summary.run.level_source).toBe("default");
    expect(summary.run.fallback_reason).toBe("no model found");
    expect(summary.run.label).toContain("fell back from 2: no model found");
    expect(summary.surfaces.data).toBeNull();
    expect(summary.advisories.checked).toBe(false);
    expect(summary.advisories.reason).toBe("--network not passed");
    const report = fs.readFileSync(path.join(runs, "grove", "EVERGREEN.md"), "utf8");
    expect(report).toContain(summary.run.label);
    expect(report).toContain("NOT CHECKED");

    const explicit = spawnSync(process.execPath, [evergreen, repo, "--level", "2", "--out", path.join(runs, "explicit")], { encoding: "utf8", env });
    expect(explicit.status).toBe(1);
    expect(explicit.stderr).toMatch(/no model found/);
  });

  it("limits a dry run to files untouched for N days", () => {
    const { repo } = gitRepo();
    const git = (args: string[], env?: NodeJS.ProcessEnv) => spawnSync("git", args, { cwd: repo, env: { ...process.env, ...env } });
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);
    git(["add", "package.json", "src/app.ts"]);
    git(["commit", "-m", "old"], { GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z" });
    fs.writeFileSync(path.join(repo, "src", "fresh.ts"), "export const fresh = 1;\n");
    git(["add", "src/fresh.ts"]);
    git(["commit", "-m", "fresh"]);
    const out = execFileSync(process.execPath, [path.resolve("engine/evergreen.mjs"), repo, "--level", "1", "--untouched-for", "30d", "--dry-run"], { encoding: "utf8" });
    const summary = JSON.parse(out.trim().split("\n").pop() ?? "{}") as { eligible: { path: string }[] };
    expect(summary.eligible.map((item) => item.path).sort()).toEqual(["package.json", "src/app.ts"]);
  });

  it("runs Level 4 through a mocked model and keeps the architecture finding", async () => {
    const { parent, repo } = gitRepo();
    fs.writeFileSync(path.join(repo, "package.json"), '{"engines":{"node":">=22"}}\n');
    fs.writeFileSync(path.join(repo, "src", "old.ts"), "export function helper() { return 1; }\n");
    fs.mkdirSync(path.join(repo, "db"));
    fs.writeFileSync(path.join(repo, "db", "schema.sql"), "create table widgets (id int);\n");
    fs.writeFileSync(path.join(repo, "README.md"), "Coming soon in 2020.\n");
    spawnSync("git", ["add", "package.json", "src/app.ts", "src/old.ts", "db/schema.sql", "README.md"], { cwd: repo });
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { messages?: { role: string; content?: string }[] };
        const system = body.messages?.[0]?.content || "";
        let message: Record<string, unknown>;
        if (system.includes("Second opinion")) message = { content: JSON.stringify({ verdict: "confirmed", reason: "still stale" }) };
        else if (system.includes("skeptic")) {
          const sawTool = body.messages?.some((item) => item.role === "tool");
          message = sawTool
            ? { content: JSON.stringify({ verdict: "confirmed", severity: "medium", reason: "the helper is still in the file", trigger: "src/old.ts:1" }) }
            : { tool_calls: [{ id: "call-1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ path: "src/old.ts" }) } }] };
        } else if (system.includes("outdated approaches")) {
          message = { content: JSON.stringify({ findings: [{ check: "outdated-approach", severity: "medium", file: "src/old.ts", lines: "1", title: "Hand-rolled helper", evidence: "function helper predates the runtime", suggested_update: "Use the runtime helper", confidence: 0.9 }] }) };
        } else message = { content: JSON.stringify({ findings: [] }) };
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ choices: [{ message }] }));
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as { port: number }).port;
    const runs = path.join(parent, "runs");
    const result = await runNode([
      path.resolve("engine/evergreen.mjs"),
      repo,
      "--level",
      "4",
      "--endpoint",
      `http://127.0.0.1:${port}/v1`,
      "--model",
      "mock",
      "--out",
      path.join(runs, "grove"),
    ]);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    const summary = JSON.parse(fs.readFileSync(path.join(runs, "grove", "summary.json"), "utf8")) as {
      confirmed: { medium: number };
      run: { level: number; stages: { architecture: boolean; second_opinion: boolean }; label: string };
    };
    expect(summary.run.level).toBe(4);
    expect(summary.run.stages.architecture).toBe(true);
    expect(summary.run.stages.second_opinion).toBe(true);
    expect(summary.confirmed.medium).toBe(1);
    expect(summary.run.label).toContain("Level 4");
  });

  it("exits 2 when --only-check cannot run at the chosen level", () => {
    const { repo } = gitRepo();
    const result = spawnSync(process.execPath, [path.resolve("engine/evergreen.mjs"), repo, "--level", "1", "--only-check", "code-fossil"], { encoding: "utf8" });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/needs level 3/);
  });
});
