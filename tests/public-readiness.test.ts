import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { countsFreshness } from "../engine/catalog.mjs";
import { runPublicReadiness, scanVisibilityText } from "../engine/public-readiness.mjs";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const drive = "Z" + ":\\" + "workspace";
const home = ["", "home", "sam", "code"].join("/");
const users = ["", "Users", "sam", "code"].join("/");
const tail = ["laptop", "ts", "net"].join(".");
const localHost = ["printer", "local"].join(".");
const lanHost = ["nas", "lan"].join(".");
const cgnat = ["100", "64", "1", "5"].join(".");
const rfc = ["192", "168", "1", "20"].join(".");
const loopback = ["127", "0", "0", "1"].join(".");
const placeholder = ["", "Users", "username", "project"].join("/");

function git(repo: string, args: string[]) {
  execFileSync("git", args, {
    cwd: repo,
    env: {
      ...process.env,
      GIT_OPTIONAL_LOCKS: "0",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  });
}

describe("public-readiness text", () => {
  it("flags machine paths, tailnet names, and configured terms, and keeps obvious placeholders", () => {
    const text = [
      `see ${drive}`,
      `see ${home}`,
      `see ${users}`,
      `host ${tail}`,
      `host ${localHost}`,
      `host ${lanHost}`,
      `addr ${cgnat}`,
      `keep ${placeholder}`,
      "keep " + ["Z", ":\\workspace\\example"].join(""),
      "machine lab-box",
    ].join("\n");
    const hits = scanVisibilityText(text, "README.md", { docs: true, privateTerms: ["lab-box"] });
    const titles = hits.map((item) => item.title);
    expect(titles).toContain("Absolute drive path");
    expect(titles).toContain("Absolute home-directory path");
    expect(titles).toContain("Tailnet hostname");
    expect(titles).toContain("Local network hostname");
    expect(titles).toContain("Tailnet address");
    expect(titles).toContain("Configured private term");
    expect(hits.some((item) => item.evidence.includes("username"))).toBe(false);
    const dotenv = scanVisibilityText("keep .env.local out of the scan", "hooks/guard.mjs", {});
    expect(dotenv.some((item) => String(item.evidence).includes("env"))).toBe(false);
    expect(hits.some((item) => String(item.evidence).includes("example"))).toBe(false);
  });

  it("limits RFC1918 addresses to docs and ignores loopback", () => {
    const docs = scanVisibilityText(`gateway ${rfc} and ${loopback}`, "docs/net.md", { docs: true });
    expect(docs.map((item) => item.title)).toContain("Private network address in docs");
    expect(docs.some((item) => item.evidence === loopback)).toBe(false);
    const code = scanVisibilityText(`gateway ${rfc}`, "src/app.ts", { docs: false });
    expect(code).toEqual([]);
  });

  it("allows a placeholder path from the fixture and a config placeholder", () => {
    const notes = fs.readFileSync(path.resolve("fixtures/public-readiness/notes.md"), "utf8");
    expect(scanVisibilityText(notes, "docs/notes.md", { docs: true })).toEqual([]);
    const custom = "D" + ":/" + "mirrors";
    const kept = scanVisibilityText(custom, "README.md", { docs: true, placeholders: [custom] });
    expect(kept).toEqual([]);
  });
});

describe("public-readiness report", () => {
  it("keeps visibility findings out of the freshness score", () => {
    const passStatus = {
      deps: "full",
      runtime: "full",
      code: "full",
      data: "none",
      docs: "full",
      agents: "full",
      media: "full",
      governance: "full",
    };
    const totals = countsFreshness(
      [{ lane: "visibility", severity: "medium", surface: "governance", check: "public-readiness", confidence: 1 }],
      passStatus,
      0.65,
    ) as unknown as { scores: Record<string, number | null>; mechanical: { medium: number } };
    expect(totals.scores.governance).toBe(100);
    expect(totals.mechanical.medium).toBe(0);
  });

  it("treats public sites and public repos as clean, and unverified GitHub links as info", async () => {
    const org = "ExampleOrg";
    const hidden = "private-tool";
    const pub = "public-tool";
    const hiddenUrl = "https://github.com/" + org + "/" + hidden;
    const publicUrl = "https://github.com/" + org + "/" + pub;
    const site = "https://ollanet.dev/";
    const files = [
      { path: "package.json", text: JSON.stringify({ name: "demo", repository: { url: "https://github.com/" + org + "/demo" } }) },
      { path: "README.md", text: `See ${hiddenUrl}\nSee ${publicUrl}\nSee ${site}\n` },
      { path: "appledger/records/session/session-1.md", text: "---\nvisibility: internal\nkind: session\n---\nnotes\n" },
      { path: "apps/web/package.json", text: '{ "name": "web", "private": true }\n' },
    ];
    const offline = await runPublicReadiness({ files, network: false, fetchImpl: null, origin: "" });
    expect(offline.block.secrets).toMatch(/gitleaks or trufflehog/);
    const unverified = offline.findings.filter((item) => item.title.includes("unverified"));
    expect(unverified.length).toBe(2);
    expect(unverified.every((item) => item.severity === "info")).toBe(true);
    expect(offline.findings.some((item) => String(item.evidence).includes("ollanet.dev"))).toBe(false);
    expect(offline.block.counts.low).toBe(0);
    expect(offline.findings.some((item) => item.title.includes("files allowlist"))).toBe(true);
    expect(offline.findings.some((item) => item.file === "apps/web/package.json")).toBe(false);

    const fetchImpl = async (target: string) => ({ status: String(target).includes(hidden) ? 404 : 200 });
    const online = await runPublicReadiness({ files, network: true, fetchImpl, origin: "" });
    const missing = online.findings.filter((item) => item.title.includes("not public"));
    expect(missing).toHaveLength(1);
    expect(missing[0]?.severity).toBe("medium");
    expect(missing[0]?.evidence).toContain("404");
    expect(online.findings.some((item) => String(item.evidence).includes(pub))).toBe(false);
    expect(online.findings.some((item) => String(item.evidence).includes("ollanet.dev"))).toBe(false);
    expect(online.findings.some((item) => item.evidence?.includes("/demo"))).toBe(false);
  });

  it("notes that a history match needs a rewrite", async () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-history-"));
    dirs.push(parent);
    const repo = path.join(parent, "grove");
    fs.mkdirSync(repo);
    const leaked = "Z" + ":/" + "workspace";
    fs.writeFileSync(path.join(repo, "README.md"), leaked + "\n");
    fs.writeFileSync(path.join(repo, "package.json"), '{"name":"grove","files":["README.md"]}\n');
    git(repo, ["init"]);
    git(repo, ["add", "README.md", "package.json"]);
    git(repo, ["commit", "-m", "leak"]);
    fs.writeFileSync(path.join(repo, "README.md"), "clean\n");
    git(repo, ["add", "README.md"]);
    git(repo, ["commit", "-m", "clean"]);
    const files = [
      { path: "README.md", text: "clean\n" },
      { path: "package.json", text: '{"name":"grove","files":["README.md"]}\n' },
    ];
    const scanned = await runPublicReadiness({ files, repo, history: true, origin: "" });
    const old = scanned.findings.find((item) => item.history);
    expect(old?.suggested_update).toMatch(/history rewrite/);
    expect(scanned.findings.some((item) => item.title === "Absolute drive path")).toBe(false);
  });
});

describe("public-readiness cli", () => {
  it("stays off unless asked, and info records do not fail --fail-on", async () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-pr-"));
    dirs.push(parent);
    const repo = path.join(parent, "grove");
    fs.mkdirSync(path.join(repo, "appledger", "records", "session"), { recursive: true });
    fs.writeFileSync(path.join(repo, "package.json"), '{"name":"grove","files":["README.md"],"repository":{"url":"https://github.com/ExampleOrg/grove"}}\n');
    fs.writeFileSync(path.join(repo, "README.md"), "See https://github.com/ExampleOrg/other and https://ollanet.dev/\n");
    fs.writeFileSync(path.join(repo, "appledger", "records", "session", "session-1.md"), "---\nvisibility: internal\nkind: session\n---\n\n");
    git(repo, ["init"]);
    git(repo, ["add", "."]);
    git(repo, ["commit", "-m", "init"]);
    const evergreen = path.resolve("engine/evergreen.mjs");
    const runs = path.join(parent, "runs");
    const off = await runNode([evergreen, repo, "--level", "1", "--only-check", "public-readiness", "--out", path.join(runs, "off")]);
    expect(off.status, off.stderr + off.stdout).toBe(0);
    const offSummary = JSON.parse(fs.readFileSync(path.join(runs, "off", "summary.json"), "utf8"));
    expect(offSummary.public_readiness.checked).toBe(true);
    expect(offSummary.public_readiness.counts.info).toBeGreaterThan(0);
    expect(offSummary.surfaces.governance).toBe(100);
    expect(fs.readFileSync(path.join(runs, "off", "EVERGREEN.md"), "utf8")).toMatch(/gitleaks or trufflehog/);

    const quiet = await runNode([evergreen, repo, "--level", "1", "--pass", "governance", "--out", path.join(runs, "quiet")]);
    const quietSummary = JSON.parse(fs.readFileSync(path.join(runs, "quiet", "summary.json"), "utf8"));
    expect(quietSummary.public_readiness.checked).toBe(false);

    const failed = await runNode([evergreen, repo, "--level", "1", "--only-check", "public-readiness", "--fail-on", "low", "--out", path.join(runs, "fail")]);
    expect(failed.status, failed.stderr + failed.stdout).toBe(0);
    const failedSummary = JSON.parse(fs.readFileSync(path.join(runs, "fail", "summary.json"), "utf8"));
    expect(failedSummary.public_readiness.counts.low).toBe(0);
    expect(failedSummary.public_readiness.counts.info).toBeGreaterThan(0);
    expect(failedSummary.public_readiness.unverified_repos).toContain("ExampleOrg/other");
  });
});

function runNode(args: string[]) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, args, { env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}
