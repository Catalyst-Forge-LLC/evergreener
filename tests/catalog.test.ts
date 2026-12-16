import { describe, expect, it } from "vitest";
import { buildLabel, countsFreshness, passStatusMap } from "../engine/catalog.mjs";

describe("run label", () => {
  it("does not call a networked Level 1 run offline", () => {
    const passStatus = passStatusMap({ level: 1, passes: ["deps", "agents"], network: true });
    const label = buildLabel({
      level: 1,
      requested: 1,
      fallback: null,
      network: true,
      passes: ["deps", "agents"],
      passStatus,
    });
    expect(label.startsWith("Level 1 (mechanical),")).toBe(true);
    expect(label).toContain("network on");
    expect(label).not.toContain("offline");
  });

  it("keeps offline for a Level 1 run with network off", () => {
    const passStatus = passStatusMap({ level: 1, passes: ["deps"], network: false });
    const label = buildLabel({
      level: 1,
      requested: 1,
      fallback: null,
      network: false,
      passes: ["deps"],
      passStatus,
    });
    expect(label).toContain("Level 1 (offline)");
    expect(label).toContain("network off");
  });
});

describe("surface scores", () => {
  it("scores agents from findings instead of leaving the pass at zero", () => {
    const passStatus = passStatusMap({ level: 1, passes: ["agents", "docs"], network: false });
    const clean = countsFreshness([], passStatus, 0.65);
    expect(clean.scores.agents).toBe(100);
    const hit = countsFreshness(
      [{ lane: "mechanical", check: "agent-dead-refs", surface: "agents", severity: "medium", confidence: 1 }],
      passStatus,
      0.65,
    );
    expect(hit.scores.agents).toBe(90);
  });
});
