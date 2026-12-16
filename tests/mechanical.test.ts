import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { runDepChecks } from "../engine/deps.mjs";
import { runMechanical } from "../engine/mechanical.mjs";
import { extractJson, parseStage1, stage1System } from "../engine/evergreen.mjs";

const now = new Date("2026-12-12T12:00:00Z");

describe("mechanical checks", () => {
  it("flags EOL Node, env drift, a passed TODO, a missing CODEOWNERS path, a past fixture date, and a due annotation", () => {
    const findings = runMechanical({
      now,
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
