import path from "node:path";

export class SweepError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface SweepRequest {
  mode: "repo" | "workspace";
  target: string;
  checks: string;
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
  const checks = input.checks || "mechanical";
  if (!["mechanical", "judgment", "all"].includes(checks)) throw new SweepError("checks must be mechanical, judgment, or all");
  if (input.mode === "workspace") {
    const args = [path.join(input.engineDir, "evergreen-all.mjs"), "--workspace", target, "--runs", input.runsDir, "--checks", checks];
    if (input.endpoint) args.push("--endpoint", input.endpoint);
    if (input.model) args.push("--model", input.model);
    if (input.host) args.push("--host", input.host);
    if (input.network) args.push("--network");
    return args;
  }
  const name = path.basename(path.resolve(target));
  const args = [path.join(input.engineDir, "evergreen.mjs"), target, "--checks", checks, "--out", path.join(input.runsDir, name)];
  if (input.endpoint) args.push("--endpoint", input.endpoint);
  if (input.model) args.push("--model", input.model);
  if (input.host) args.push("--host", input.host);
  if (input.network) args.push("--network");
  return args;
}
