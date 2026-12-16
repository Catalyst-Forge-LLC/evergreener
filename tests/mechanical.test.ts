import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runDepChecks } from "../engine/deps.mjs";
import { runMechanical } from "../engine/mechanical.mjs";
import { extractJson, parseStage1, stage1System } from "../engine/evergreen.mjs";
import { isFixturePath } from "../engine/repo-tools.mjs";
import { selectForModel } from "../engine/triage.mjs";

const now = new Date("2026-12-12T12:00:00Z");

describe("mechanical checks", () => {
  it("flags EOL Node, env drift, a passed TODO, a missing CODEOWNERS path, a past fixture date, and a due annotation", () => {
    const findings = runMechanical({
      now,
      includeFixtures: true,
      files: [
        { path: "package.json", text: '{\n  "engines": { "node": "18" }\n}\n' },
        { path: ".env.example", text: "GONE_KEY=\n" },
        { path: "src/app.ts", text: "const key = process.env.NEW_KEY;\n// TODO(2024-01-01): see `docs/gone.md`\n" },
        { path: "CODEOWNERS", text: "missing/path.ts @someone\n" },
        { path: "fixtures/dates.json", text: '{ "launch": "2020-06-01" }\n' },
        { path: "README.md", text: "Price <!-- evergreen: verify-by 2020-01 -->\n" },
        { path: "src/ok.test.ts", text: "it.skip('later', () => {});\n" },
      ],
    });
    const ids = findings.map((item) => item.check);
    expect(ids).toContain("eol-runtime-ci");
    expect(ids).toContain("env-example-drift");
    expect(ids).toContain("closed-todo");
    expect(ids).toContain("inactive-codeowners");
    expect(ids).toContain("past-test-dates");
    expect(findings.find((item) => item.check === "past-test-dates" && item.file === "fixtures/dates.json")).toBeTruthy();
    expect(ids).toContain("verify-by");
    expect(findings.find((item) => item.check === "env-example-drift" && item.title.includes("NEW_KEY"))).toBeTruthy();
  });

  it("flags a legacy config, a dead agent path, and an EOL CI pin", () => {
    const findings = runMechanical({
      now,
      files: [
        { path: "package.json", text: '{\n  "engines": { "node": ">=20" },\n  "dependencies": { "request": "^2.88.2", "node-fetch": "^2.7.0" },\n  "scripts": { "test": "vitest" }\n}\n' },
        { path: ".travis.yml", text: "language: node_js\n" },
        { path: "AGENTS.md", text: "Run `pnpm missing` after reading `scripts/gone.sh`.\n" },
        { path: ".github/workflows/ci.yml", text: "node-version: '18'\nuses: actions/checkout@v3\n" },
      ],
    });
    const ids = findings.map((item) => item.check);
    expect(ids).toContain("eol-runtime-ci");
    expect(ids).toContain("legacy-tool-config");
    expect(ids).toContain("agent-dead-refs");
    expect(findings.find((item) => item.check === "eol-runtime-ci" && item.file.endsWith("ci.yml"))).toBeTruthy();
  });

  it("flags superseded packages and polyfills the runtime already ships", () => {
    const findings = runDepChecks({
      files: [{ path: "package.json", text: '{ "engines": { "node": "20" }, "dependencies": { "request": "2.88.2", "node-fetch": "2.7.0" } }\n' }],
      enabled: new Set(["superseded-deps", "unneeded-polyfill"]),
    });
    expect(findings.map((item) => item.check).sort()).toEqual(["superseded-deps", "unneeded-polyfill"]);
  });

  it("leaves a supported open Node range alone", () => {
    const findings = runMechanical({
      now,
      files: [{ path: "package.json", text: '{ "engines": { "node": ">=22" } }\n' }],
    });
    expect(findings.filter((item) => item.check === "eol-runtime-ci")).toEqual([]);
  });

  it("leaves a future verify-by annotation alone", () => {
    const findings = runMechanical({
      now,
      files: [{ path: "README.md", text: "<!-- evergreen: verify-by 2027-06 -->\n" }],
    });
    expect(findings).toEqual([]);
  });

  it("skips sample trees, TODO.md filenames, and the checker's own template", () => {
    const checker = fs.readFileSync(new URL("../engine/mechanical.mjs", import.meta.url), "utf8");
    const findings = runMechanical({
      now,
      only: new Set(["closed-todo", "verify-by", "past-test-dates"]),
      files: [
        { path: "engine/mechanical.mjs", text: checker },
        { path: "docs/v1-spec.md", text: "Covered by a mocked endpoint (`TODO.md`). Noted on 2020-01-01.\nSee TODO.md.\n" },
        { path: "tests/stale.test.ts", text: "it.skip('old', () => {});\n// TODO(2020-01-01): see `docs/gone.md`\n" },
        { path: "fixtures/sample-src/grove/README.md", text: "Coming soon in 2024.\n\nPricing <!-- evergreen: verify-by 2020-01 -->\n" },
        { path: "src/live.test.ts", text: "it.skip('later', () => {});\n" },
        { path: "src/app.ts", text: "// TODO(2020-01-01): see `docs/gone.md`\n// TODO: also read `TODO.md`\n" },
      ],
    });
    const hit = findings.map((item) => item.file);
    expect(hit).not.toContain("engine/mechanical.mjs");
    expect(hit).not.toContain("docs/v1-spec.md");
    expect(hit).not.toContain("tests/stale.test.ts");
    expect(hit).not.toContain("fixtures/sample-src/grove/README.md");
    expect(findings.filter((item) => item.file === "src/live.test.ts").map((item) => item.check)).toEqual(["past-test-dates"]);
    const todos = findings.filter((item) => item.file === "src/app.ts" && item.check === "closed-todo");
    expect(todos.map((item) => item.title)).toEqual(["TODO date 2020-01-01 has passed", "TODO points at a missing path"]);
  });

  it("skips fixture directories unless includeFixtures is set, and still checks tests/", () => {
    const winFixture = path.win32.join("fixtures", "win.json");
    const posixFixture = path.posix.join("tests", "fixtures", "old.json");
    const files = [
      { path: "README.md", text: "Price <!-- evergreen: verify-by 2020-01 -->\n" },
      { path: "src/app.ts", text: "// TODO(2020-01-01): see `docs/gone.md`\n" },
      { path: "src/live.test.ts", text: "it.skip('later', () => {});\n" },
      { path: "tests/stale.test.ts", text: "it.skip('old', () => {});\n// TODO(2020-01-01): see `docs/gone.md`\n" },
      { path: "fixtures/dates.json", text: '{ "launch": "2020-06-01" }\n' },
      { path: "fixtures/sample-src/grove/README.md", text: "Pricing <!-- evergreen: verify-by 2020-01 -->\n" },
      { path: "__fixtures__/note.md", text: "Noted on 2020-03-01.\n" },
      { path: "testdata/sample.json", text: '{ "when": "2019-05-01" }\n' },
      { path: "fixture/readme.md", text: "Due 2018-01-01.\n" },
      { path: "demo-runs/grove/README.md", text: "Launch 2017-01-01.\n" },
      { path: posixFixture, text: '{ "when": "2016-01-01" }\n' },
      { path: winFixture, text: '{ "when": "2015-01-01" }\n' },
    ];
    const skipped = runMechanical({
      now,
      only: new Set(["closed-todo", "verify-by", "past-test-dates"]),
      files,
    });
    expect([...new Set(skipped.map((item) => item.file))].sort()).toEqual(["README.md", "src/app.ts", "src/live.test.ts"]);
    expect(skipped.find((item) => item.file === "src/live.test.ts")?.check).toBe("past-test-dates");
    expect(skipped.find((item) => item.file === "tests/stale.test.ts")).toBeUndefined();
    expect(skipped.some((item) => isFixturePath(item.file))).toBe(false);

    const included = runMechanical({
      now,
      includeFixtures: true,
      only: new Set(["closed-todo", "verify-by", "past-test-dates"]),
      files,
    });
    const fixtureFindings = included.filter((item) => isFixturePath(item.file));
    expect(fixtureFindings.length).toBeGreaterThan(0);
    expect(fixtureFindings.every((item) => item.check === "past-test-dates")).toBe(true);
    expect(fixtureFindings.map((item) => item.file)).toEqual(expect.arrayContaining([
      "fixtures/dates.json",
      "__fixtures__/note.md",
      "testdata/sample.json",
      "fixture/readme.md",
      "demo-runs/grove/README.md",
      posixFixture,
      winFixture,
    ]));
    expect(included.find((item) => item.file === "fixtures/sample-src/grove/README.md")).toBeUndefined();
    expect(included.find((item) => item.file === "tests/stale.test.ts")).toBeUndefined();
    expect(included.find((item) => item.file === "src/live.test.ts")?.check).toBe("past-test-dates");
    expect(included.find((item) => item.file === "README.md")?.check).toBe("verify-by");
  });
});

describe("fixture paths", () => {
  it("classifies fixture directories and leaves tests/ and ordinary files alone", () => {
    expect(isFixturePath("fixtures/sample-src/grove/README.md")).toBe(true);
    expect(isFixturePath(path.win32.join("fixtures", "sample-src", "grove", "README.md"))).toBe(true);
    expect(isFixturePath(path.posix.join("__fixtures__", "note.md"))).toBe(true);
    expect(isFixturePath(path.win32.join("pkg", "testdata", "sample.json"))).toBe(true);
    expect(isFixturePath("fixture/readme.md")).toBe(true);
    expect(isFixturePath("demo-runs/grove/summary.json")).toBe(true);
    expect(isFixturePath(path.posix.join("tests", "fixtures", "old.json"))).toBe(true);
    expect(isFixturePath("tests/live.test.ts")).toBe(false);
    expect(isFixturePath("src/app.ts")).toBe(false);
    expect(isFixturePath("src/fixtures.ts")).toBe(false);
    expect(isFixturePath(path.win32.join("src", "app.ts"))).toBe(false);
  });

  it("keeps fixture files out of the judgment list unless includeFixtures is set", () => {
    const files = [
      { path: "package.json", text: "{}\n", bytes: 3 },
      { path: "README.md", text: "Current.\n", bytes: 9 },
      { path: "src/app.ts", text: "export const n = 1;\n", bytes: 20 },
      { path: "tests/live.test.ts", text: "it.skip('later', () => {});\n", bytes: 28 },
      { path: "fixtures/sample-src/grove/README.md", text: "<!-- evergreen: verify-by 2026-01 -->\n", bytes: 40 },
      { path: path.win32.join("__fixtures__", "note.md"), text: "demo\n", bytes: 5 },
      { path: "testdata/sample.json", text: "{}\n", bytes: 3 },
    ];
    const level2 = selectForModel(files, 2).map((file: { path: string }) => file.path);
    expect(level2).toContain("README.md");
    expect(level2).toContain("package.json");
    expect(level2).not.toContain("fixtures/sample-src/grove/README.md");
    expect(level2).not.toContain(path.win32.join("__fixtures__", "note.md"));

    const level3 = selectForModel(files, 3).map((file: { path: string }) => file.path);
    expect(level3).toContain("src/app.ts");
    expect(level3).toContain("tests/live.test.ts");
    expect(level3).not.toContain("fixtures/sample-src/grove/README.md");
    expect(level3).not.toContain("testdata/sample.json");
    expect(level3).not.toContain(path.win32.join("__fixtures__", "note.md"));

    const opted = selectForModel(files, 2, Infinity, { includeFixtures: true }).map((file: { path: string }) => file.path);
    expect(opted).toContain("fixtures/sample-src/grove/README.md");
    expect(opted).toContain("README.md");

    const optedAll = selectForModel(files, 3, Infinity, { includeFixtures: true }).map((file: { path: string }) => file.path);
    expect(optedAll).toEqual(expect.arrayContaining([
      "fixtures/sample-src/grove/README.md",
      path.win32.join("__fixtures__", "note.md"),
      "testdata/sample.json",
      "tests/live.test.ts",
      "src/app.ts",
    ]));
  });
});

describe("stage 1 parser", () => {
  it("keeps known checks and drops invented ones", () => {
    const raw = JSON.stringify({
      findings: [
        { check: "temporal-copy", severity: "medium", lines: "4", title: "Coming soon", evidence: "coming soon", suggested_update: "Say it shipped", confidence: 0.8 },
        { check: "not-a-check", severity: "high", lines: "1", title: "Nope", evidence: "x", confidence: 0.9 },
      ],
    });
    const findings = parseStage1("```json\n" + raw + "\n```");
    expect(findings).toHaveLength(1);
    expect(findings[0].check).toBe("temporal-copy");
  });

  it("rejects prose", () => {
    expect(() => parseStage1("here are some thoughts")).toThrow(/JSON/);
  });

  it("pulls a JSON object out of prose", () => {
    const parsed = extractJson('Now I have the file. {"findings":[]}');
    expect(parsed).toEqual({ findings: [] });
  });

  it("keeps the stage 1 system prompt a single string", () => {
    const prompt = stage1System(["temporal-copy", "xfacts-prose"]);
    expect(typeof prompt).toBe("string");
    expect(prompt).toContain("xfacts-prose");
    expect(prompt).toContain("inputs_fingerprint");
    expect(Array.isArray(stage1System(["temporal-copy"]))).toBe(false);
  });
});

describe("agent-dead-refs", () => {
  it("keeps real misses and drops the local-run false positives", () => {
    const template = '`${rel}` is named in ${file.path} and is not a tracked file.';
    const files = [
      { path: "package.json", text: JSON.stringify({ scripts: { test: "vitest", build: "vite build" } }) },
      { path: "README.md", text: "hello\n" },
      { path: "site/index.html", text: "<p>site</p>\n" },
      { path: "appledger/profiles/forgetrail.yaml", text: "profile: forgetrail\n" },
      { path: ".cursor/rules/forgetrail-phase-status.mdc", text: "phase\n" },
      { path: "engine/mechanical.mjs", text: template + "\n" },
      {
        path: ".cursor/rules/example.mdc",
        text: [
          "See `README.md` and `forgetrail-phase-status.mdc`.",
          "Directories `site/` and `appledger/`.",
          "Bind `127.0.0.1` and `my-macbook:8000` and version `1.2.3`.",
          "Output lives in `runs/report.json`.",
          "Do not run `npm publish`, `pnpm publish`, or `yarn npm publish`.",
          "The npm package is public. Use pnpm package in prose.",
          "Run `pnpm build` after `pnpm missing-script`.",
          "The guide `docs/gone.md` moved.",
          "If a legacy `docs/maybe.md` exists, leave it.",
          "Write `runs/` output `.generated.json` beside the report.",
          template,
        ].join("\n"),
      },
      { path: "tests/AGENTS.md", text: "See `docs/not-real.md` and run `pnpm not-a-test-script`.\n" },
      { path: "fixtures/demo-runs/AGENTS.md", text: "See `docs/also-gone.md`.\n" },
    ];
    const findings = runMechanical({
      files,
      only: new Set(["agent-dead-refs"]),
      isIgnored: (rel: string) => rel === "runs" || rel.startsWith("runs/"),
    });
    const evidence = findings.map((item) => item.evidence);
    expect(evidence).toEqual([
      expect.stringContaining("`missing-script`"),
      expect.stringContaining("`docs/gone.md`"),
    ]);
  });
});
