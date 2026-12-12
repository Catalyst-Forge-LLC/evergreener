import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadRuns } from "../src/lib/server/runs";

describe("demo runs", () => {
  it("loads the grove fixture with a docs freshness score and both lanes", () => {
    const loaded = loadRuns(path.resolve("fixtures/demo-runs"));
    expect(loaded.repos.map((repo) => repo.name)).toEqual(["grove"]);
    expect(loaded.metrics.surfaces.docs).toBe(62);
    expect(loaded.findings.map((finding) => finding.lane).sort()).toEqual(["judgment", "mechanical"]);
    expect(loaded.findings.find((finding) => finding.verdict === "confirmed")?.title).toMatch(/Coming soon/);
  });
});
