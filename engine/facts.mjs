// Offline repo-facts block. Built from tracked files only.

import { isLockfile, isManifest } from "./classify.mjs";

const FRAMEWORKS = ["react", "react-dom", "vue", "svelte", "next", "@angular/core", "express", "fastify", "django", "flask", "fastapi", "rails", "spring-boot"];

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function quoted(text, key) {
  const match = text.match(new RegExp(key + "\\s*[:=]\\s*[\"']([^\"']+)[\"']"));
  return match ? match[1] : null;
}

function depEntries(obj) {
  if (!obj || typeof obj !== "object") return [];
  return Object.entries(obj).filter((entry) => typeof entry[1] === "string");
}

function majorOf(version) {
  const match = String(version).match(/(\d+)/);
  return match ? match[1] : null;
}

export function stripPeerSuffix(version) {
  const text = String(version ?? "");
  const cut = text.indexOf("(");
  return (cut >= 0 ? text.slice(0, cut) : text).trim();
}

export function buildRepoFacts({ files, dates = {}, now = new Date(), level = 1, filePath = null }) {
  const lines = ["Today: " + now.toISOString().slice(0, 10)];
  if (filePath) lines.push("Recent commit: " + (dates[filePath] ? String(dates[filePath]).slice(0, 10) : "unknown"));
  const runtimes = [];
  const deps = [];
  const named = [];
  const frameworks = [];
  const byPath = new Map(files.map((file) => [file.path, file]));

  const pkg = byPath.get("package.json");
  if (pkg) {
    const json = parseJson(pkg.text);
    if (json?.engines && typeof json.engines === "object") {
      for (const [name, value] of Object.entries(json.engines)) {
        if (typeof value === "string") runtimes.push(`engines.${name}: ${value}`);
      }
    }
    for (const [section, scope] of [["dependencies", "runtime"], ["devDependencies", "dev"], ["optionalDependencies", "runtime"]]) {
      for (const [name, version] of depEntries(json?.[section])) {
        deps.push(`npm ${name} ${version} (${scope}, declared)`);
        named.push({ name, version });
      }
    }
  }
  for (const name of [".nvmrc", ".node-version", ".python-version", ".ruby-version"]) {
    const file = byPath.get(name);
    if (file) runtimes.push(`${name}: ${file.text.trim().split(/\r?\n/)[0]}`);
  }
  const tools = byPath.get(".tool-versions");
  if (tools) {
    for (const line of tools.text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith("#")) runtimes.push(`.tool-versions: ${trimmed}`);
    }
  }
  for (const file of files) {
    if (!/^dockerfile/i.test(file.path.split("/").pop() || "")) continue;
    const from = file.text.match(/^FROM\s+(\S+)/im);
    if (from) runtimes.push(`${file.path} FROM ${from[1]}`);
  }
  const pyproject = [...byPath.values()].find((file) => file.path.endsWith("pyproject.toml"));
  if (pyproject) {
    const requires = quoted(pyproject.text, "requires-python");
    if (requires) runtimes.push(`requires-python: ${requires}`);
    const rust = quoted(pyproject.text, "rust-version");
    if (rust) runtimes.push(`rust-version: ${rust}`);
  }
  const cargo = [...byPath.values()].find((file) => file.path.endsWith("Cargo.toml"));
  if (cargo) {
    const rust = cargo.text.match(/^\s*rust-version\s*=\s*"([^"]+)"/m);
    if (rust) runtimes.push(`rust-version: ${rust[1]}`);
  }
  const gomod = byPath.get("go.mod") || [...byPath.values()].find((file) => file.path.endsWith("go.mod"));
  if (gomod) {
    const go = gomod.text.match(/^go\s+(\d+\.\d+(?:\.\d+)?)/m);
    if (go) runtimes.push(`go directive: ${go[1]}`);
    for (const match of gomod.text.matchAll(/^\s*([A-Za-z0-9./_-]+)\s+v([0-9][^\s]*)/gm)) {
      deps.push(`Go ${match[1]} v${match[2]} (declared)`);
      named.push({ name: match[1], version: match[2] });
    }
  }
  for (const file of files) {
    if (!isManifest(file.path) || file.path === "package.json") continue;
    if (file.path.endsWith("requirements.txt") || /requirements.*\.txt$/.test(file.path)) {
      for (const line of file.text.split(/\r?\n/)) {
        const match = line.match(/^([A-Za-z0-9_.-]+)\s*==\s*([^\s#]+)/);
        if (match) {
          deps.push(`PyPI ${match[1]} ${match[2]} (declared)`);
          named.push({ name: match[1], version: match[2] });
        }
      }
    }
  }

  if (level >= 4) {
    for (const file of files) {
      if (!isLockfile(file.path)) continue;
      const resolved = resolvedVersions(file).slice(0, 80);
      for (const item of resolved) {
        deps.push(`${item.ecosystem} ${item.name} ${item.version} (resolved, ${file.path})`);
        named.push({ name: item.name, version: item.version });
      }
    }
  }

  const seenFramework = new Set();
  for (const entry of named) {
    if (seenFramework.has(entry.name) || !FRAMEWORKS.includes(entry.name)) continue;
    const major = majorOf(entry.version);
    if (!major) continue;
    seenFramework.add(entry.name);
    frameworks.push(`${entry.name} ${major}`);
  }

  if (runtimes.length) {
    lines.push("Runtimes:");
    for (const row of runtimes) lines.push("- " + row);
  }
  if (deps.length) {
    lines.push("Dependencies:");
    for (const row of deps.slice(0, 200)) lines.push("- " + row);
  }
  if (frameworks.length) {
    lines.push("Frameworks:");
    for (const row of frameworks) lines.push("- " + row);
  }
  return lines.join("\n");
}

function resolvedVersions(file) {
  if (file.path.endsWith("package-lock.json") || file.path.endsWith("npm-shrinkwrap.json")) {
    try {
      const json = JSON.parse(file.text);
      const out = [];
      for (const [key, value] of Object.entries(json.packages || {})) {
        if (!key.includes("node_modules/") || !value?.version) continue;
        const name = key.split("node_modules/").pop();
        if (name) out.push({ ecosystem: "npm", name, version: value.version });
      }
      return out;
    } catch {
      return [];
    }
  }
  return [];
}
