// Model-pass file selection. Lockfiles are never sent to a model.
// Level 2 keeps the ranked high-staleness set. Level 3+ keeps every eligible file.

import { isAgentPath, isDataPath, isDocsPath, isGovernancePath, isLockfile, isManifest, isRuntimePath } from "./classify.mjs";
import { isFixturePath } from "./repo-tools.mjs";

const MODEL_SKIP_EXT = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "ico", "mp4", "webm", "mov", "mp3", "wav",
  "pdf", "zip", "gz", "tgz", "wasm", "woff", "woff2", "ttf", "otf", "eot", "bin", "exe", "dll", "so", "dylib", "class", "jar",
]);

export const MODEL_BYTE_CAP = 256 * 1024;

function extOf(rel) {
  const base = rel.split("/").pop() || "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : "";
}

export function isGeneratedPath(rel) {
  return /(^|\/)(dist|build|coverage|vendor)\//.test(rel) || /\.min\.(js|css)$/.test(rel) || rel.endsWith(".map");
}

export function isBinaryFile(file) {
  if (MODEL_SKIP_EXT.has(extOf(file.path))) return true;
  if (typeof file.text === "string" && file.text.includes("\0")) return true;
  return false;
}

export function modelEligible(file, { includeFixtures = false } = {}) {
  if (!file?.path) return false;
  if (!includeFixtures && isFixturePath(file.path)) return false;
  if (file.path.split("/").includes("node_modules")) return false;
  if (isLockfile(file.path)) return false;
  if (isGeneratedPath(file.path)) return false;
  if (isBinaryFile(file)) return false;
  if ((file.bytes ?? file.text?.length ?? 0) > MODEL_BYTE_CAP) return false;
  return true;
}

/** Lower rank is examined first. Null means the file is outside the Level 2 set. */
export function level2Rank(file) {
  const rel = file.path;
  if (isManifest(rel)) return 0;
  if (rel.startsWith(".github/workflows/") || /^dockerfile/i.test(rel.split("/").pop() || "") || /compose\.ya?ml$/.test(rel)) return 1;
  if (isRuntimePath(rel)) return 2;
  if (/^README/i.test(rel.split("/").pop() || "") || /^[^/]+\.md$/.test(rel) || /^docs\/[^/]+\.md$/.test(rel)) return 3;
  if (file.pass === "agents" || isAgentPath(rel)) return 4;
  if (file.pass === "data" || isDataPath(rel)) return 5;
  if (file.pass === "governance" || isGovernancePath(rel)) return 6;
  if (isDocsPath(rel) && file.pass === "docs") return 7;
  return null;
}

export function selectForModel(files, level, limit = Infinity, { includeFixtures = false } = {}) {
  if (level < 2) return [];
  const eligible = files.filter((file) => modelEligible(file, { includeFixtures }));
  const ranked = level === 2 ? eligible.filter((file) => level2Rank(file) != null) : eligible.slice();
  ranked.sort((a, b) => (level2Rank(a) ?? 50) - (level2Rank(b) ?? 50) || a.path.localeCompare(b.path));
  const cap = Number.isFinite(limit) ? limit : ranked.length;
  return ranked.slice(0, cap);
}
