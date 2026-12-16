import { describe, expect, it } from "vitest";
import { buildRepoFacts } from "../engine/facts.mjs";

describe("repo facts", () => {
  it("reads the svelte package, not a similarly named plugin", () => {
    const facts = buildRepoFacts({
      files: [
        {
          path: "package.json",
          text: JSON.stringify({
            dependencies: { express: "^4.18.2", "express-rate-limit": "^7.1.0" },
            devDependencies: { svelte: "^5.60.2", "@sveltejs/vite-plugin-svelte": "^7.3.3", next: "^14.2.0" },
          }),
        },
        { path: "requirements.txt", text: "django==4.2.1\n" },
      ],
    });
    expect(facts).toContain("svelte 5");
    expect(facts).not.toContain("svelte 7");
    expect(facts).toContain("express 4");
    expect(facts).not.toMatch(/express 7/);
    expect(facts).toContain("next 14");
    expect(facts).toContain("django 4");
  });

  it("does not invent svelte from the vite plugin alone", () => {
    const facts = buildRepoFacts({
      files: [{ path: "package.json", text: JSON.stringify({ devDependencies: { "@sveltejs/vite-plugin-svelte": "^7.3.3" } }) }],
    });
    expect(facts.split("Frameworks:")[1] ?? "").not.toMatch(/^- svelte /m);
  });
});
