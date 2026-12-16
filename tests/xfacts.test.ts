import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { parseFrontmatter, runXFacts } from "../engine/xfacts.mjs";

const now = new Date("2026-12-14T00:00:00Z");
const enabled = new Set(["xfacts-label-drift", "featurefacts-drift"]);

function label(front: string, body = "Grove is a scanner.\n") {
  return `---\n${front}\n---\n${body}`;
}

const appFront = `app_facts_version: "0.1.0"
name: Grove
type: library
status: active
license: MIT
version: "1.2.0"
stack:
  language: typescript
key_dependencies:
  - name: svelte
    purpose: UI
    version: "5.0.0"
build: {}
generated:
  date: "2026-12-01"
  generator: appfacts
`;

describe("xfacts frontmatter", () => {
  it("reads nested fields and key_dependencies", () => {
    const parsed = parseFrontmatter(label(appFront)) as { data: { version: string; key_dependencies: unknown; generated: { date: string } }; body: string } | null;
    expect(parsed?.data.version).toBe("1.2.0");
    expect(parsed?.data.key_dependencies).toEqual([{ name: "svelte", purpose: "UI", version: "5.0.0" }]);
    expect(parsed?.data.generated.date).toBe("2026-12-01");
    expect(parsed?.body).toContain("Grove is a scanner");
  });
});

describe("xfacts-label-drift", () => {
  it("flags a version mismatch, a missing dependency, a major mismatch, and a license that contradicts private", () => {
    const findings = runXFacts({
      now,
      enabled,
      files: [
        {
          path: "APP_FACTS.md",
          text: label(
            appFront
              .replace('version: "1.2.0"', 'version: "9.9.9"')
              .replace("    purpose: UI\n    version: \"5.0.0\"\n", "    purpose: UI v4\n  - name: left-pad\n    purpose: padding\n"),
          ),
        },
        { path: "package.json", text: JSON.stringify({ version: "1.2.0", private: true, license: "MIT", dependencies: { svelte: "^5.0.0" } }) },
        { path: "LICENSE", text: "MIT License\n\nPermission is hereby granted, free of charge\n" },
      ],
    });
    const titles = findings.map((item) => item.title);
    expect(titles.some((title) => title.includes("version 9.9.9"))).toBe(true);
    expect(titles.some((title) => title.includes("left-pad"))).toBe(true);
    expect(titles.some((title) => title.includes("svelte major"))).toBe(true);
    expect(titles.some((title) => title.includes("contradicts package.json private"))).toBe(true);
    expect(findings.every((item) => !String(item.evidence).includes("inputs_fingerprint was recomputed"))).toBe(true);
  });

  it("flags an old generated.date only when a later commit exists", () => {
    const text = label(appFront.replace('date: "2026-12-01"', 'date: "2020-01-01"'));
    const quiet = runXFacts({
      now,
      enabled,
      dates: { "APP_FACTS.md": "2019-06-01T00:00:00Z" },
      files: [{ path: "APP_FACTS.md", text }, { path: "package.json", text: '{"version":"1.2.0","license":"MIT","dependencies":{"svelte":"^5.0.0"}}' }],
    });
    expect(quiet.some((item) => item.title.includes("generated.date"))).toBe(false);
    const stale = runXFacts({
      now,
      enabled,
      dates: { "src/app.ts": "2026-11-01T00:00:00Z" },
      files: [{ path: "APP_FACTS.md", text }, { path: "package.json", text: '{"version":"1.2.0","license":"MIT","dependencies":{"svelte":"^5.0.0"}}' }],
    });
    expect(stale.some((item) => item.title.includes("generated.date"))).toBe(true);
  });

  it("compares the app version with the root and workspace manifests, not a nested site package", () => {
    const findings = runXFacts({
      now,
      enabled,
      files: [
        { path: "APP_FACTS.md", text: label(appFront) },
        { path: "package.json", text: JSON.stringify({ version: "1.2.0", license: "MIT", dependencies: { svelte: "^5.0.0" } }) },
        { path: "site/package.json", text: JSON.stringify({ name: "bugsweeper-site", version: "0.0.1", private: true }) },
        { path: "docs/package.json", text: JSON.stringify({ name: "docs", version: "0.0.1" }) },
        { path: "packages/api/package.json", text: JSON.stringify({ name: "api", version: "9.9.9", license: "MIT" }) },
      ],
    });
    const versionFindings = findings.filter((item) => item.title.includes("version"));
    expect(versionFindings).toHaveLength(1);
    expect(versionFindings[0].evidence).toContain("packages/api/package.json is 9.9.9");
    expect(versionFindings[0].evidence).not.toContain("site/package.json");
    expect(versionFindings[0].evidence).not.toContain("docs/package.json");
  });

  it("reports a missing APP_FACTS.md only when the repo opts in", () => {
    const silent = runXFacts({ now, enabled, files: [{ path: "README.md", text: "hi\n" }] });
    expect(silent).toEqual([]);
    const opted = runXFacts({ now, enabled, config: { xfacts: { expect: ["appfacts"] } }, files: [{ path: "README.md", text: "hi\n" }] });
    expect(opted).toHaveLength(1);
    expect(opted[0].severity).toBe("info");
    expect(opted[0].title).toMatch(/missing/);
  });
});

describe("featurefacts-drift", () => {
  it("flags a missing manifest, a projection mismatch, a stale command, and a missing route", () => {
    const body = label(`feature_facts_version: "0.2.0"
mode: map-backed
name: Grove
generated:
  date: "2026-10-22"
  generator: featurefacts
  generator_version: "0.2.6"
  projection_fingerprint: "abc"
`, "Commands.\n");
    const hash = createHash("sha256").update(body, "utf8").digest("hex");
    const findings = runXFacts({
      now,
      enabled,
      files: [
        { path: "FEATURE_FACTS.md", text: body },
        {
          path: ".featurefacts/manifest.json",
          text: JSON.stringify({
            fingerprints: { projection: "def" },
            artifacts: [{ path: "FEATURE_FACTS.md", sha256: hash }],
          }),
        },
        {
          path: ".featurefacts/surfaces.json",
          text: JSON.stringify({
            surfaces: [
              { kind: "command", ref: "scan", locator: { path: "src/cli.ts" } },
              { kind: "command", ref: "bin grove", locator: { path: "package.json" } },
              { kind: "route", ref: "/gone", locator: { path: "src/routes/gone/+page.svelte" } },
            ],
          }),
        },
        { path: "src/cli.ts", text: "program.command('show')\n" },
        { path: "package.json", text: '{"bin":{"other":"bin/other.mjs"}}' },
        { path: "src/routes/findings/+page.svelte", text: "<h1>Findings</h1>\n" },
      ],
    });
    const titles = findings.map((item) => item.title);
    expect(titles.some((title) => title.includes("not regenerated"))).toBe(true);
    expect(titles.some((title) => title.includes("command scan"))).toBe(true);
    expect(titles.some((title) => title.includes("bin grove"))).toBe(true);
    expect(titles.some((title) => title.includes("route /gone"))).toBe(true);
    expect(titles.some((title) => title.includes("/findings"))).toBe(false);
  });

  it("stays quiet when the projection fingerprint and label hash match", () => {
    const body = "---\nfeature_facts_version: \"0.2.0\"\ngenerated:\n  projection_fingerprint: abc\n---\nLabel.\n";
    const hash = createHash("sha256").update(body, "utf8").digest("hex");
    const findings = runXFacts({
      now,
      enabled,
      files: [
        { path: "FEATURE_FACTS.md", text: body },
        { path: ".featurefacts/manifest.json", text: JSON.stringify({ fingerprints: { projection: "abc" }, artifacts: [{ path: "FEATURE_FACTS.md", sha256: hash }] }) },
      ],
    });
    expect(findings).toEqual([]);
  });

  it("flags FEATURE_FACTS.md without a manifest", () => {
    const findings = runXFacts({
      now,
      enabled,
      files: [{ path: "FEATURE_FACTS.md", text: "---\nname: Grove\n---\nLabel.\n" }],
    });
    expect(findings.map((item) => item.title)).toEqual(["FEATURE_FACTS.md has no .featurefacts/manifest.json"]);
  });
});
