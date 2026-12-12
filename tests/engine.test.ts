import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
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

describe("evergreen cli", () => {
  it("dry-runs without writing inside the repo and refuses an inside --out", () => {
    const { parent, repo } = gitRepo();
    const evergreen = path.resolve("engine/evergreen.mjs");
    const out = execFileSync(process.execPath, [evergreen, repo, "--checks", "mechanical", "--dry-run"], { encoding: "utf8" });
    const summary = JSON.parse(out.trim().split("\n").pop() ?? "{}") as { eligible: { path: string }[] };
    expect(summary.eligible.map((item) => item.path).sort()).toEqual(["package.json", "src/app.ts"]);
    expect(fs.existsSync(path.join(repo, "EVERGREEN.md"))).toBe(false);

    expect(() =>
      execFileSync(process.execPath, [evergreen, repo, "--checks", "mechanical", "--out", path.join(repo, "inside")], { encoding: "utf8" }),
    ).toThrow();

    const runs = path.join(parent, "runs");
    execFileSync(process.execPath, [evergreen, repo, "--checks", "mechanical", "--out", path.join(runs, "grove")], { encoding: "utf8" });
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
});
