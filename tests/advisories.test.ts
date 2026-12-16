import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyBaseline, scanAdvisories } from "../engine/advisories.mjs";
import { listUntrackedLockfiles } from "../engine/repo-tools.mjs";
import { parseNpmLock, parsePnpmLock } from "../engine/lockfiles.mjs";
import { queryOsv } from "../engine/osv.mjs";

const dirs: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(() => resolve(null)))));
});

function npmLock() {
  return JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { dependencies: { undici: "6.19.0" }, devDependencies: { "left-pad": "1.3.0" } },
      "node_modules/undici": { version: "6.19.0" },
      "node_modules/left-pad": { version: "1.3.0", dev: true },
    },
  });
}

describe("lockfiles", () => {
  it("reads npm lockfile scope and pnpm importer versions", () => {
    const npm = parseNpmLock(npmLock());
    const undici = npm.packages?.find((item: { name: string }) => item.name === "undici");
    const left = npm.packages?.find((item: { name: string }) => item.name === "left-pad");
    expect(undici?.scope).toBe("runtime");
    expect(left?.scope).toBe("dev");
    const pnpm = parsePnpmLock(`
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      undici:
        specifier: 6.19.0
        version: 6.19.0
    devDependencies:
      left-pad:
        specifier: 1.3.0
        version: 1.3.0
  apps/web:
    dependencies:
      undici:
        specifier: 6.19.0
        version: 6.19.0
packages:
  undici@6.19.0:
    resolution: {integrity: sha}
  left-pad@1.3.0:
    resolution: {integrity: sha}
snapshots:
  undici@6.19.0: {}
  left-pad@1.3.0: {}
`);
    const merged = pnpm.packages?.find((item: { name: string; scope?: string; importers?: string[] }) => item.name === "undici");
    expect(merged?.scope).toBe("runtime");
    expect(merged?.importers.sort()).toEqual([".", "apps/web"]);
  });
});

describe("osv client", () => {
  it("batches, caches, and maps advisory severity without a second query", async () => {
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), "evergreen-osv-"));
    dirs.push(cache);
    let queries = 0;
    const fetchImpl = async (url: string) => {
      queries += 1;
      if (String(url).includes("querybatch")) {
        return jsonResponse({ results: [{ vulns: [{ id: "GHSA-test-test-test" }] }, { vulns: [] }] });
      }
      return jsonResponse({
        id: "GHSA-test-test-test",
        aliases: ["CVE-2026-0001"],
        severity: [{ type: "CVSS_V3", score: "7.5" }],
        database_specific: { severity: "HIGH" },
        affected: [{ ranges: [{ events: [{ introduced: "0" }, { fixed: "6.21.1" }] }] }],
      });
    };
    const packages = [
      { ecosystem: "npm", name: "undici", version: "6.19.0" },
      { ecosystem: "npm", name: "left-pad", version: "1.3.0" },
    ];
    const first = await queryOsv(packages, { fetchImpl, cacheDir: cache, sleep: async () => {}, now: Date.parse("2026-12-14T00:00:00Z") });
    expect(first.idsByKey.get("npm|undici|6.19.0")).toEqual(["GHSA-test-test-test"]);
    expect(first.cache.query.misses).toBe(2);
    const second = await queryOsv(packages, { fetchImpl, cacheDir: cache, sleep: async () => {}, now: Date.parse("2026-12-14T01:00:00Z") });
    expect(second.cache.query.hits).toBe(2);
    expect(queries).toBe(2);
  });

  it("retries a 429 and then reads the batch", async () => {
    let calls = 0;
    const waits: number[] = [];
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) return jsonResponse({ error: "slow" }, 429, { "retry-after": "1" });
      return jsonResponse({ results: [{ vulns: [] }] });
    };
    const result = await queryOsv([{ ecosystem: "npm", name: "left-pad", version: "1.3.0" }], {
      fetchImpl,
      sleep: async (ms: number) => {
        waits.push(ms);
      },
    });
    expect(result.failed).toEqual([]);
    expect(result.stats.rate_limited).toBe(1);
    expect(waits[0]).toBe(1000);
  });
});

describe("advisory scan", () => {
  it("keeps advisory severity off the freshness lane and diffs a baseline", async () => {
    const fetchImpl = async (url: string, init?: { body?: string }) => {
      if (String(url).includes("querybatch")) {
        const body = JSON.parse(init?.body || "{}") as { queries?: { package: { name: string } }[] };
        const results = (body.queries || []).map((query) => (query.package.name === "undici" ? { vulns: [{ id: "GHSA-test-test-test" }] } : { vulns: [] }));
        return jsonResponse({ results });
      }
      return jsonResponse({
        id: "GHSA-test-test-test",
        aliases: ["CVE-2026-0001"],
        database_specific: { severity: "HIGH" },
        affected: [{ ranges: [{ events: [{ fixed: "6.21.1" }] }] }],
      });
    };
    const block = await scanAdvisories({
      files: [{ path: "package-lock.json", text: npmLock() }],
      manifests: [],
      fetchImpl,
      noCache: true,
      sleep: async () => {},
      now: new Date("2026-12-14T00:00:00Z"),
    });
    expect(block.checked).toBe(true);
    expect(block.counts.by_severity.high).toBe(1);
    expect(block.items[0].scope).toBe("runtime");
    expect(block.items[0].lane).toBe("advisory");
    expect(block.items[0].fixed_in).toEqual(["6.21.1"]);
    const next = structuredClone(block);
    next.items = [];
    applyBaseline(block, null);
    expect(block.changes.new).toBeNull();
    expect(block.items[0].change).toBe("current");
    applyBaseline(next, block);
    expect(next.changes.resolved).toBe(1);
    expect(next.items.find((item: { change?: string; package?: string }) => item.change === "resolved")?.package).toBe("undici");
  });
});

describe("vendored lockfiles", () => {
  it("leaves node_modules and vendor lockfiles out of not_scanned", async () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-vendor-"));
    dirs.push(parent);
    const repo = path.join(parent, "grove");
    fs.mkdirSync(path.join(repo, "site", "node_modules", ".pnpm", "pkg"), { recursive: true });
    fs.mkdirSync(path.join(repo, "vendor"), { recursive: true });
    fs.mkdirSync(path.join(repo, "extra"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\nvendor/\n");
    fs.writeFileSync(path.join(repo, "package.json"), "{}\n");
    fs.writeFileSync(path.join(repo, "site", "node_modules", ".pnpm", "pkg", "yarn.lock"), "# yarn lockfile v1\n");
    fs.writeFileSync(path.join(repo, "vendor", "yarn.lock"), "# yarn lockfile v1\n");
    fs.writeFileSync(path.join(repo, "extra", "yarn.lock"), "# yarn lockfile v1\n");
    spawnSync("git", ["init"], { cwd: repo });
    spawnSync("git", ["add", "package.json", ".gitignore"], { cwd: repo });
    const listed = listUntrackedLockfiles(repo).map((item) => item.path);
    expect(listed).toContain("extra/yarn.lock");
    expect(listed.some((item) => item.includes("node_modules") || item.startsWith("vendor/"))).toBe(false);

    let fetched = false;
    const block = await scanAdvisories({
      files: [{ path: "site/node_modules/.pnpm/pkg/yarn.lock", text: "# yarn lockfile v1\n" }],
      untracked: [{ path: "vendor/yarn.lock", reason: "untracked: gitignored" }],
      fetchImpl: async () => {
        fetched = true;
        throw new Error("network");
      },
      noCache: true,
    });
    expect(fetched).toBe(false);
    expect(block.not_scanned).toEqual([]);
  });
});

describe("advisory cli", () => {
  it("queries the injected OSV base, fails the advisory threshold, and rolls a workspace up", async () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-adv-"));
    dirs.push(parent);
    const repo = path.join(parent, "grove");
    fs.mkdirSync(repo);
    fs.writeFileSync(path.join(repo, "package.json"), '{"dependencies":{"undici":"6.19.0"}}\n');
    fs.writeFileSync(path.join(repo, "package-lock.json"), npmLock());
    spawnSync("git", ["init"], { cwd: repo });
    spawnSync("git", ["add", "package.json", "package-lock.json"], { cwd: repo });
    const server = await listen((req, res) => {
      if (req.url?.includes("querybatch")) {
        res.end(JSON.stringify({ results: [{ vulns: [{ id: "GHSA-test-test-test" }] }, { vulns: [] }] }));
        return;
      }
      res.end(JSON.stringify({ id: "GHSA-test-test-test", database_specific: { severity: "HIGH" }, affected: [{ ranges: [{ events: [{ fixed: "6.21.1" }] }] }] }));
    });
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const runs = path.join(parent, "runs");
    const env = { ...process.env, EVERGREEN_OSV_BASE: base, EVERGREEN_OSV_RETRIES: "0", EVERGREEN_OSV_TIMEOUT_MS: "2000", GIT_OPTIONAL_LOCKS: "0" };
    const once = await runNode([path.resolve("engine/evergreen.mjs"), repo, "--level", "1", "--pass", "deps", "--only-check", "known-advisories", "--network", "--fail-on-advisory", "high", "--out", path.join(runs, "grove"), "--no-cache"], env);
    expect(once.status, once.stderr + "\n" + once.stdout).toBe(4);
    const summary = JSON.parse(fs.readFileSync(path.join(runs, "grove", "summary.json"), "utf8")) as { surfaces: { deps: number }; advisories: { counts: { total: number } } };
    expect(summary.advisories.counts.total).toBe(1);
    expect(summary.surfaces.deps).toBe(100);

    const rolled = await runNode([path.resolve("engine/evergreen-all.mjs"), "--workspace", parent, "--runs", runs, "--level", "1", "--pass", "deps", "--only-check", "known-advisories", "--network", "--no-cache"], env);
    expect(rolled.status).toBe(0);
    const advisories = JSON.parse(fs.readFileSync(path.join(runs, "advisories.json"), "utf8")) as { advisories: { package: string; change: string }[]; changes: { new: null } };
    expect(advisories.advisories[0].package).toBe("undici");
    expect(advisories.changes.new).toBeNull();
    expect(fs.readFileSync(path.join(runs, "SUMMARY.md"), "utf8")).toContain("First run: no baseline");
  });
});

function runNode(args: string[], env: NodeJS.ProcessEnv) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, args, { env });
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

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

function listen(handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void) {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      handler(req, res, Buffer.concat(chunks).toString("utf8"));
    });
  });
  servers.push(server);
  return new Promise<http.Server>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}
