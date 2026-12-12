import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import type { UiSweepState } from "#lib/types";
import { projectRoot } from "./config";
import { SweepError, buildSweepArgs, type SweepRequest } from "./sweep-args";

interface ActiveSweep {
  proc: ChildProcess;
  mode: "repo" | "workspace";
  startedAt: string;
  target: string;
  lines: string[];
  partial: string;
  stopping: boolean;
}

let current: ActiveSweep | null = null;

function pushLine(line: string) {
  if (!current) return;
  current.lines.push(line);
  if (current.lines.length > 500) current.lines.splice(0, current.lines.length - 500);
}

export function uiSweepState(): UiSweepState & { lines: string[] } {
  const running = !!current && current.proc.exitCode === null && current.proc.signalCode === null && !current.stopping;
  return {
    running,
    mode: current?.mode ?? null,
    startedAt: current?.startedAt ?? null,
    pid: running ? current?.proc.pid ?? null : null,
    target: current?.target ?? null,
    exitCode: current?.proc.exitCode ?? null,
    lines: current?.lines.slice(-200) ?? [],
  };
}

export function stopUiSweep(): { stopped: boolean } {
  if (!current || current.proc.exitCode !== null) return { stopped: false };
  current.stopping = true;
  current.proc.kill("SIGTERM");
  pushLine("[evergreener] stop requested");
  return { stopped: true };
}

export function startUiSweep(input: Omit<SweepRequest, "engineDir">): UiSweepState {
  if (current && current.proc.exitCode === null && !current.stopping) {
    throw new SweepError("A scan is already running.", 409);
  }
  const args = buildSweepArgs({ ...input, engineDir: path.join(projectRoot(), "engine") });
  const child = spawn(process.execPath, args, {
    cwd: projectRoot(),
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  current = {
    proc: child,
    mode: input.mode,
    startedAt: new Date().toISOString(),
    target: path.resolve(input.target),
    lines: ["[evergreener] started " + input.mode],
    partial: "",
    stopping: false,
  };
  const consume = (chunk: Buffer) => {
    if (!current || current.proc !== child) return;
    current.partial += chunk.toString("utf8");
    const parts = current.partial.split(/\r?\n/);
    current.partial = parts.pop() ?? "";
    for (const line of parts) pushLine(line);
  };
  child.stdout?.on("data", consume);
  child.stderr?.on("data", consume);
  child.on("exit", (code) => {
    if (!current || current.proc !== child) return;
    if (current.partial) pushLine(current.partial);
    pushLine("[evergreener] exited " + (code ?? 1));
  });
  child.on("error", (err: Error) => pushLine("[evergreener] failed to start: " + err.message));
  return uiSweepState();
}
