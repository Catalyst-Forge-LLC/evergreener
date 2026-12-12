import { describe, expect, it } from "vitest";
import { runMechanical } from "../engine/mechanical.mjs";
import { parseStage1 } from "../engine/evergreen.mjs";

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

  it("leaves a future verify-by annotation alone", () => {
    const findings = runMechanical({
      now,
      files: [{ path: "README.md", text: "<!-- evergreen: verify-by 2027-06 -->\n" }],
    });
    expect(findings).toEqual([]);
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
});
