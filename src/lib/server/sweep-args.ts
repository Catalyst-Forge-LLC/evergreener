import path from "node:path";

export class SweepError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const LEVELS = new Set(["", "1", "2", "3", "4"]);
const PASSES = ["deps", "runtime", "code", "data", "docs", "agents", "media", "governance"];

export interface SweepRequest {
  mode: "repo" | "workspace";
  target: string;
  level: string;
  passes: string;
  endpoint: string;
  model: string;
  host: string;
  network: boolean;
  runsDir: string;
  engineDir: string;
}

export function buildSweepArgs(input: SweepRequest): string[] {
  const target = input.target.trim();
  if (!target) throw new SweepError("Choose a repository or workspace path.");
  const level = (input.level || "").trim();
  if (!LEVELS.has(level)) throw new SweepError("level must be 1, 2, 3, 4, or empty for the default");
  const passes = input.passes
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  for (const pass of passes) {
    if (!PASSES.includes(pass)) throw new SweepError("unknown pass " + pass);
  }
  const shared: string[] = [];
  if (level) shared.push("--level", level);
  if (passes.length) shared.push("--pass", passes.join(","));
  if (input.endpoint) shared.push("--endpoint", input.endpoint);
  if (input.model) shared.push("--model", input.model);
  if (input.host) shared.push("--host", input.host);
  if (input.network) shared.push("--network");
  if (input.mode === "workspace") {
    return [path.join(input.engineDir, "evergreen-all.mjs"), "--workspace", target, "--runs", input.runsDir, ...shared];
  }
  const name = path.basename(path.resolve(target));
  return [path.join(input.engineDir, "evergreen.mjs"), target, "--out", path.join(input.runsDir, name), ...shared];
}
