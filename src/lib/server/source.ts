import fs from "node:fs";
import path from "node:path";
import { isInside } from "#lib/paths";
import type { SourcePreview } from "#lib/types";
import { projectRoot } from "./config";

function isSecret(rel: string): boolean {
  const base = rel.split("/").pop()?.toLowerCase() ?? "";
  return /^\.env(\..*)?$/.test(base) || base === ".npmrc" || base === ".netrc" || /\.(pem|key)$/.test(base);
}

export function locateRepoRoot(recorded: string | null | undefined): string | null {
  if (!recorded?.trim()) return null;
  const candidates = path.isAbsolute(recorded) ? [recorded] : [path.resolve(process.cwd(), recorded), path.resolve(projectRoot(), recorded)];
  for (const candidate of candidates) {
    try {
      const real = fs.realpathSync(candidate);
      if (fs.statSync(real).isDirectory()) return real;
    } catch {
      /* try the next */
    }
  }
  return null;
}

export function readSourcePreview(repoRoot: string | null | undefined, relFile: string, lineSpec: string): SourcePreview {
  const root = locateRepoRoot(repoRoot);
  if (!root) return { available: false, reason: "Repo root is not available locally." };
  const given = relFile.trim().replace(/\\/g, "/");
  if (!given || given.includes("..") || path.isAbsolute(given) || isSecret(given)) {
    return { available: false, reason: "Refusing to read this path." };
  }
  const abs = path.resolve(root, given);
  if (!isInside(abs, root)) return { available: false, reason: "Path is outside the repo." };
  let text: string;
  try {
    text = fs.readFileSync(abs, "utf8");
  } catch {
    return { available: false, reason: "File is not on disk." };
  }
  const match = lineSpec.match(/(\d+)/);
  const target = match ? Number(match[1]) : 1;
  const rows = text.split(/\r?\n/);
  const start = Math.max(1, target - 4);
  const end = Math.min(rows.length, target + 4);
  return {
    available: true,
    file: given,
    lines: rows.slice(start - 1, end).map((line, index) => ({
      n: start + index,
      text: line.slice(0, 400),
      hit: start + index === target,
    })),
  };
}
