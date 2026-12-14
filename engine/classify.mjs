// One pass per tracked file. Config `surfaces` overrides the heuristic.
// Legacy keys: `agentContext` maps to `agents`. `ci` maps to `runtime`,
// except CODEOWNERS (governance) and manifests (deps).

import { PASSES } from "./catalog.mjs";

export const LOCKFILE_NAMES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "Cargo.lock",
  "go.sum",
  "poetry.lock",
  "uv.lock",
  "Pipfile.lock",
  "Gemfile.lock",
  "composer.lock",
]);

const MEDIA_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "mp4", "webm", "mov", "ico"]);

const CHECK_ORDER = ["agents", "media", "governance", "deps", "data", "runtime", "docs", "code"];

function baseName(rel) {
  return rel.split("/").pop() || rel;
}

function extOf(rel) {
  const base = baseName(rel).toLowerCase();
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot + 1) : "";
}

export function isLockfile(rel) {
  return LOCKFILE_NAMES.has(baseName(rel));
}

export function isAgentPath(rel) {
  const base = baseName(rel);
  if (base === "AGENTS.md" || base === "CLAUDE.md" || base === ".cursorrules") return true;
  if (rel === ".cursor" || rel.startsWith(".cursor/") || rel.includes("/.cursor/")) return true;
  if (rel.startsWith("prompts/") || rel.includes("/prompts/")) return true;
  return false;
}

export function isGovernancePath(rel) {
  const base = baseName(rel);
  if (base === "CODEOWNERS" || base === "SECURITY.md") return true;
  if (rel.startsWith(".github/ISSUE_TEMPLATE") || rel.startsWith(".github/PULL_REQUEST_TEMPLATE")) return true;
  if (rel === ".github/pull_request_template.md") return true;
  return false;
}

export function isManifest(rel) {
  const base = baseName(rel);
  const lower = base.toLowerCase();
  if (["package.json", "pyproject.toml", "go.mod", "cargo.toml", "gemfile", "composer.json", "pipfile"].includes(lower)) return true;
  return /^requirements.*\.txt$/i.test(base);
}

export function isDataPath(rel) {
  const base = baseName(rel).toLowerCase();
  if (rel.startsWith("migrations/") || rel.includes("/migrations/")) return true;
  if (rel.startsWith("alembic/") || rel.includes("/alembic/")) return true;
  if (base === "schema.prisma" || base === "schema.rb" || base.endsWith(".proto")) return true;
  if (/schema.*\.sql$/.test(base) || base.endsWith(".prisma")) return true;
  return false;
}

export function isRuntimePath(rel) {
  const base = baseName(rel);
  if (rel.startsWith(".github/workflows/") || rel.startsWith(".github/actions/")) return true;
  if (/^dockerfile/i.test(base) || base === "docker-compose.yml" || base === "compose.yaml" || base === "compose.yml") return true;
  if ([".nvmrc", ".node-version", ".python-version", ".ruby-version", ".tool-versions", ".env.example"].includes(base)) return true;
  if (["tsconfig.json", "jsconfig.json", ".travis.yml", "tslint.json", "appveyor.yml", ".jshintrc", "Makefile", "justfile"].includes(base)) return true;
  if (base.startsWith(".eslintrc") || base.startsWith("eslint.config.")) return true;
  if (base.startsWith(".prettierrc") || base.startsWith("prettier.config.")) return true;
  return false;
}

export function isDocsPath(rel) {
  if (rel.startsWith("docs/") || rel.startsWith("site/")) return true;
  return rel.endsWith(".md") || rel.endsWith(".mdx") || rel.endsWith(".rst");
}

export function isMediaPath(rel) {
  return MEDIA_EXT.has(extOf(rel));
}

function heuristic(rel) {
  if (isAgentPath(rel)) return "agents";
  if (isMediaPath(rel)) return "media";
  if (isGovernancePath(rel)) return "governance";
  if (isManifest(rel) || isLockfile(rel)) return "deps";
  if (isDataPath(rel)) return "data";
  if (isRuntimePath(rel)) return "runtime";
  if (isDocsPath(rel)) return "docs";
  return "code";
}

function matchGlob(rel, pattern) {
  const body = pattern.replace(/\\/g, "/").replace(/^\//, "");
  const escaped = body
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "::DS::")
    .replace(/\*/g, "[^/]*")
    .replace(/::DS::/g, ".*");
  return new RegExp("^" + escaped + "$").test(rel);
}

function patternsFor(surfaces, pass) {
  if (Array.isArray(surfaces?.[pass])) return surfaces[pass].filter((item) => typeof item === "string");
  if (pass === "agents" && Array.isArray(surfaces?.agentContext)) {
    return surfaces.agentContext.filter((item) => typeof item === "string");
  }
  if (pass === "runtime" && Array.isArray(surfaces?.ci)) {
    return surfaces.ci.filter((item) => typeof item === "string");
  }
  return null;
}

function legacyCiPass(rel) {
  if (isGovernancePath(rel)) return "governance";
  if (isManifest(rel) || isLockfile(rel)) return "deps";
  return "runtime";
}

export function passFor(rel, config = {}) {
  const surfaces = config.surfaces ?? {};
  const clean = String(rel || "").replace(/\\/g, "/");
  for (const pass of CHECK_ORDER) {
    const patterns = patternsFor(surfaces, pass);
    if (!patterns) continue;
    const hit = patterns.some((pattern) => pattern === clean || matchGlob(clean, pattern));
    if (!hit) continue;
    if (pass === "runtime" && !Array.isArray(surfaces.runtime) && Array.isArray(surfaces.ci)) return legacyCiPass(clean);
    return pass;
  }
  return heuristic(clean);
}

export function passNames() {
  return PASSES;
}
