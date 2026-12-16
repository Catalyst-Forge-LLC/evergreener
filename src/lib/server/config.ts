import fs from "node:fs";
import path from "node:path";
import type { RunsSource } from "#lib/types";

const configDir = path.join(process.cwd(), ".evergreener");
const configPath = path.join(configDir, "ui-config.json");

let override: string | null | undefined;

function readPersisted(): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, "utf8")) as { runsDir?: unknown };
    if (typeof parsed?.runsDir === "string" && parsed.runsDir.trim()) return parsed.runsDir.trim();
  } catch {
    /* no saved override */
  }
  return null;
}

function persisted(): string | null {
  if (override === undefined) override = readPersisted();
  return override;
}

export function projectRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "package.json")) && fs.existsSync(path.join(dir, "fixtures", "demo-runs"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export function demoRunsDir(): string {
  return path.resolve(projectRoot(), "fixtures", "demo-runs");
}

export function isDemoDir(dir: string): boolean {
  const demo = demoRunsDir();
  try {
    return fs.realpathSync(dir) === fs.realpathSync(demo);
  } catch {
    return path.resolve(dir) === path.resolve(demo);
  }
}

function existsDir(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

export function resolveRunsDir(): { dir: string; source: RunsSource; missing: boolean } {
  const chosen = persisted();
  if (chosen) {
    const dir = path.resolve(chosen);
    return { dir, source: "override", missing: !existsDir(dir) };
  }
  const env = process.env.EVERGREENER_RUNS_DIR?.trim();
  if (env) {
    const dir = path.resolve(env);
    return { dir, source: "env", missing: !existsDir(dir) };
  }
  const local = path.resolve(projectRoot(), "runs");
  if (existsDir(local)) return { dir: local, source: "default", missing: false };
  const demo = demoRunsDir();
  return { dir: demo, source: "demo", missing: !existsDir(demo) };
}

export function setRunsOverride(dir: string | null): void {
  fs.mkdirSync(configDir, { recursive: true });
  if (dir == null || dir.trim() === "") {
    override = null;
    try {
      fs.unlinkSync(configPath);
    } catch {
      /* already absent */
    }
    return;
  }
  const abs = path.resolve(dir.trim());
  if (!existsDir(abs)) throw new Error("Runs directory does not exist: " + abs);
  override = abs;
  const tmp = configPath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ runsDir: abs }, null, 2));
  fs.renameSync(tmp, configPath);
}
