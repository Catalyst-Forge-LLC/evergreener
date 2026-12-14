// Lockfile readers. Git-tracked text only. No registry calls.

import { LOCKFILE_NAMES } from "./classify.mjs";
import { stripPeerSuffix } from "./facts.mjs";

const SCOPE_RANK = { runtime: 3, dev: 2, unknown: 1 };

export function worstScope(scopes) {
  let best = "unknown";
  for (const scope of scopes) {
    if ((SCOPE_RANK[scope] || 0) > (SCOPE_RANK[best] || 0)) best = scope;
  }
  return best;
}

export function splitPackageKey(key) {
  const bare = stripPeerSuffix(String(key).replace(/^\//, ""));
  const at = bare.lastIndexOf("@");
  if (at <= 0) return null;
  const version = bare.slice(at + 1);
  if (!/^\d/.test(version) && !/^v\d/.test(version)) return null;
  return { name: bare.slice(0, at), version };
}

function unquote(value) {
  const text = String(value ?? "").trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1);
  }
  return text;
}

/** Indent-sensitive YAML subset: maps, duplicate-key merges, one-line scalars. */
export function parseSimpleYaml(text) {
  const root = {};
  const stack = [{ indent: -1, value: root }];
  let skipAbove = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (/^\s*#/.test(raw) || !raw.trim() || raw.trim() === "---") continue;
    const indent = raw.match(/^ */)[0].length;
    if (skipAbove != null) {
      if (indent > skipAbove) continue;
      skipAbove = null;
    }
    const line = raw.trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1].value;
    if (!parent || typeof parent !== "object" || Array.isArray(parent)) continue;
    const split = splitYamlKey(line);
    if (!split) continue;
    if (split.val == null || split.val === "|" || split.val === ">") {
      if (split.val === "|" || split.val === ">") {
        skipAbove = indent;
        parent[split.key] = "";
        continue;
      }
      if (!parent[split.key] || typeof parent[split.key] !== "object" || Array.isArray(parent[split.key])) parent[split.key] = {};
      stack.push({ indent, value: parent[split.key] });
      continue;
    }
    parent[split.key] = unquote(split.val);
  }
  return root;
}

function splitYamlKey(line) {
  let quote = null;
  let brace = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") brace += 1;
    else if (ch === "}" && brace > 0) brace -= 1;
    else if (ch === ":" && brace === 0) {
      const key = unquote(line.slice(0, i).trim());
      const rest = line.slice(i + 1).trim();
      if (!key) return null;
      return { key, val: rest === "" ? null : rest };
    }
  }
  return null;
}

function closure(roots, edges) {
  const seen = new Set();
  const queue = [...roots];
  while (queue.length) {
    const key = queue.pop();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    for (const next of edges.get(key) || []) queue.push(next);
  }
  return seen;
}

function addHit(map, key, hit) {
  const row = map.get(key) || { ecosystem: hit.ecosystem, name: hit.name, version: hit.version, importers: new Map(), lockfile: hit.lockfile, declared: false };
  const prev = row.importers.get(hit.importer) || "unknown";
  row.importers.set(hit.importer, worstScope([prev, hit.scope]));
  if (hit.declared) row.declared = true;
  map.set(key, row);
}

function rowsFrom(map) {
  return [...map.values()].map((row) => ({
    ecosystem: row.ecosystem,
    name: row.name,
    version: row.version,
    lockfile: row.lockfile,
    declared: row.declared,
    importers: [...row.importers.keys()],
    scope: worstScope([...row.importers.values()]),
    scopesByImporter: Object.fromEntries(row.importers),
  }));
}

function packageKey(name, version) {
  return `${name}@${stripPeerSuffix(version)}`;
}

export function parsePnpmLock(text, lockfile = "pnpm-lock.yaml") {
  const doc = parseSimpleYaml(text);
  const importers = doc.importers && typeof doc.importers === "object" ? doc.importers : null;
  const packages = doc.packages && typeof doc.packages === "object" ? doc.packages : null;
  if (!importers && !packages && !doc.dependencies) return { ok: false, reason: "could not parse lockfile" };
  const graphSource = doc.snapshots && typeof doc.snapshots === "object" ? doc.snapshots : packages || {};
  const edges = new Map();
  const known = new Map();
  const remember = (rawKey) => {
    const parsed = splitPackageKey(rawKey);
    if (!parsed) return;
    known.set(packageKey(parsed.name, parsed.version), parsed);
    known.set(String(rawKey), parsed);
  };
  for (const rawKey of Object.keys(packages || {})) remember(rawKey);
  for (const [rawKey, body] of Object.entries(graphSource)) {
    remember(rawKey);
    const deps = [];
    if (body && typeof body === "object") {
      for (const [depName, depVersion] of Object.entries(body.dependencies || {})) {
        if (typeof depVersion !== "string") continue;
        deps.push(packageKey(depName, depVersion));
      }
    }
    edges.set(String(rawKey), deps);
    const stripped = packageKey(...(() => {
      const parsed = splitPackageKey(rawKey);
      return parsed ? [parsed.name, parsed.version] : ["", ""];
    })());
    if (stripped !== "@" && !edges.has(stripped)) edges.set(stripped, deps);
  }
  const map = new Map();
  const importerEntries = importers
    ? Object.entries(importers)
    : [[".", { dependencies: doc.dependencies || {}, devDependencies: doc.devDependencies || {} }]];
  const linked = (key) => edges.get(key) || edges.get(stripPeerSuffix(key)) || [];
  const walk = (roots) => {
    const seen = new Set();
    const queue = [...roots];
    while (queue.length) {
      const key = queue.pop();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      for (const next of linked(key)) queue.push(next);
    }
    return seen;
  };
  for (const [importerPath, body] of importerEntries) {
    if (!body || typeof body !== "object") continue;
    const importer = importerPath === "." ? "." : importerPath;
    const roots = { runtime: [], dev: [] };
    for (const [section, scope] of [["dependencies", "runtime"], ["devDependencies", "dev"], ["optionalDependencies", "runtime"]]) {
      for (const [name, meta] of Object.entries(body[section] || {})) {
        const version = typeof meta === "string" ? meta : meta?.version;
        if (typeof version !== "string") continue;
        const key = packageKey(name, version);
        roots[scope === "dev" ? "dev" : "runtime"].push(key);
        if (!known.has(key)) known.set(key, { name, version: stripPeerSuffix(version) });
      }
    }
    const runtime = walk(roots.runtime);
    const dev = walk(roots.dev);
    for (const key of new Set([...runtime, ...dev])) {
      const parsed = known.get(key) || splitPackageKey(key);
      if (!parsed) continue;
      const scope = runtime.has(key) ? "runtime" : "dev";
      addHit(map, `npm|${parsed.name}|${stripPeerSuffix(parsed.version)}`, {
        ecosystem: "npm",
        name: parsed.name,
        version: stripPeerSuffix(parsed.version),
        importer,
        scope,
        lockfile,
      });
    }
  }
  return { ok: true, ecosystem: "npm", packages: rowsFrom(map), importers: importerEntries.map(([importer]) => (importer === "." ? "." : importer)) };
}

export function parseNpmLock(text, lockfile = "package-lock.json") {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "could not parse lockfile" };
  }
  const packages = json.packages;
  if (!packages || typeof packages !== "object") return { ok: false, reason: "unsupported lockfile format" };
  const importerNames = new Set(["."]);
  for (const key of Object.keys(packages)) {
    if (key && !key.includes("node_modules")) importerNames.add(key);
  }
  const flat = new Map();
  for (const [key, body] of Object.entries(packages)) {
    if (!key.includes("node_modules/") || !body?.version) continue;
    const name = key.split("node_modules/").pop();
    if (!name) continue;
    const version = String(body.version);
    const prefix = key.split("node_modules/")[0].replace(/\/$/, "");
    const importer = prefix || ".";
    addHit(flat, `npm|${name}|${version}`, {
      ecosystem: "npm",
      name,
      version,
      importer,
      scope: body.dev ? "dev" : "runtime",
      lockfile,
    });
  }
  return { ok: true, ecosystem: "npm", packages: rowsFrom(flat), importers: [...importerNames] };
}

function manifestNpmScopes(manifests) {
  const runtime = new Set();
  const dev = new Set();
  for (const manifest of manifests) {
    if (!manifest.path.endsWith("package.json")) continue;
    try {
      const json = JSON.parse(manifest.text);
      for (const name of Object.keys(json.dependencies || {})) runtime.add(name);
      for (const name of Object.keys(json.devDependencies || {})) dev.add(name);
    } catch {
      /* ignore invalid manifests */
    }
  }
  return { runtime, dev };
}

export function parseYarnLock(text, lockfile = "yarn.lock", manifests = []) {
  const blocks = [];
  let current = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!raw.startsWith(" ") && !raw.startsWith("\t")) {
      if (current) blocks.push(current);
      current = { header: raw.trim().replace(/:$/, ""), version: null };
      continue;
    }
    if (!current) continue;
    const version = raw.match(/^\s+version[:\s]+["']?([^"'\s]+)["']?/);
    if (version) current.version = version[1];
  }
  if (current) blocks.push(current);
  const map = new Map();
  for (const block of blocks) {
    if (!block.version) continue;
    const first = block.header.split(",")[0].trim();
    const parsed = splitPackageKey(unquote(first).replace(/@npm:/, "@"));
    if (!parsed) continue;
    const scopes = manifestNpmScopes(manifests);
    let scope = "unknown";
    if (scopes.runtime.has(parsed.name)) scope = "runtime";
    else if (scopes.dev.has(parsed.name)) scope = "dev";
    addHit(map, `npm|${parsed.name}|${block.version}`, {
      ecosystem: "npm",
      name: parsed.name,
      version: block.version,
      importer: ".",
      scope,
      lockfile,
    });
  }
  if (!map.size && text.trim()) return { ok: false, reason: "could not parse lockfile" };
  return { ok: true, ecosystem: "npm", packages: rowsFrom(map), importers: ["."] };
}

export function parseGoSum(text, lockfile = "go.sum") {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(/^(\S+)\s+(v\S+?)(\/go\.mod)?\s+\S+/);
    if (!match || match[3]) continue;
    addHit(map, `Go|${match[1]}|${match[2]}`, {
      ecosystem: "Go",
      name: match[1],
      version: match[2],
      importer: ".",
      scope: "runtime",
      lockfile,
    });
  }
  return { ok: true, ecosystem: "Go", packages: rowsFrom(map), importers: ["."] };
}

function parseTomlPackages(text) {
  const packages = [];
  let current = null;
  let listKey = null;
  let list = null;
  const flushList = () => {
    if (current && listKey) current[listKey] = list || [];
    listKey = null;
    list = null;
  };
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[[")) {
      flushList();
      if (current) packages.push(current);
      current = { table: line.slice(2, -2).trim() };
      continue;
    }
    if (line.startsWith("[")) {
      flushList();
      continue;
    }
    if (!current) continue;
    if (listKey && line === "]") {
      flushList();
      continue;
    }
    if (listKey) {
      const item = line.replace(/,$/, "").trim();
      if (item) list.push(unquote(item));
      continue;
    }
    const array = line.match(/^([A-Za-z0-9_-]+)\s*=\s*\[(.*)$/);
    if (array) {
      const rest = array[2];
      if (rest.includes("]")) {
        current[array[1]] = rest
          .replace(/\]\s*$/, "")
          .split(",")
          .map((part) => unquote(part.trim()))
          .filter(Boolean);
      } else {
        listKey = array[1];
        list = [];
      }
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (kv) current[kv[1]] = unquote(kv[2].replace(/,$/, ""));
  }
  flushList();
  if (current) packages.push(current);
  return packages;
}

export function parseCargoLock(text, lockfile = "Cargo.lock", manifests = []) {
  const tables = parseTomlPackages(text).filter((item) => item.table === "package" && item.name && item.version);
  if (!tables.length && text.trim()) return { ok: false, reason: "could not parse lockfile" };
  const devDirect = new Set();
  const runtimeDirect = new Set();
  for (const manifest of manifests) {
    let section = "";
    for (const raw of manifest.text.split(/\r?\n/)) {
      const header = raw.trim().match(/^\[([^\]]+)\]$/);
      if (header) {
        section = header[1];
        continue;
      }
      const name = raw.match(/^([A-Za-z0-9_-]+)\s*=/);
      if (!name) continue;
      if (section === "dependencies" || section.endsWith(".dependencies")) runtimeDirect.add(name[1]);
      if (section === "dev-dependencies" || section.endsWith(".dev-dependencies")) devDirect.add(name[1]);
    }
  }
  const edges = new Map();
  for (const table of tables) {
    const deps = Array.isArray(table.dependencies) ? table.dependencies.map((item) => String(item).split(/\s+/)[0]) : [];
    edges.set(table.name, deps);
  }
  const runtimeReach = closure([...runtimeDirect], edges);
  const devReach = closure([...devDirect], edges);
  const map = new Map();
  for (const table of tables) {
    let scope = "unknown";
    if (runtimeDirect.has(table.name) || runtimeReach.has(table.name)) scope = "runtime";
    else if (devDirect.has(table.name) || devReach.has(table.name)) scope = "dev";
    addHit(map, `crates.io|${table.name}|${table.version}`, {
      ecosystem: "crates.io",
      name: table.name,
      version: table.version,
      importer: ".",
      scope,
      lockfile,
    });
  }
  return { ok: true, ecosystem: "crates.io", packages: rowsFrom(map), importers: ["."] };
}

export function parsePoetryLock(text, lockfile = "poetry.lock") {
  const tables = parseTomlPackages(text).filter((item) => item.table === "package" && item.name && item.version);
  if (!tables.length && text.trim()) return { ok: false, reason: "could not parse lockfile" };
  const map = new Map();
  for (const table of tables) {
    const groups = Array.isArray(table.groups) ? table.groups.map((item) => item.toLowerCase()) : [];
    const category = String(table.category || "").toLowerCase();
    let scope = "unknown";
    if (category === "main" || groups.includes("main")) scope = "runtime";
    else if (category === "dev" || groups.some((group) => group.includes("dev"))) scope = "dev";
    addHit(map, `PyPI|${table.name}|${table.version}`, {
      ecosystem: "PyPI",
      name: table.name,
      version: table.version,
      importer: ".",
      scope,
      lockfile,
    });
  }
  return { ok: true, ecosystem: "PyPI", packages: rowsFrom(map), importers: ["."] };
}

export function parseUvLock(text, lockfile = "uv.lock") {
  const tables = parseTomlPackages(text).filter((item) => item.table === "package" && item.name && item.version);
  if (!tables.length && text.includes("version =") === false && text.trim()) return { ok: false, reason: "could not parse lockfile" };
  const root = tables.find((item) => !item.version || item.source?.includes("virtual"));
  const devNames = new Set();
  const runtimeNames = new Set();
  for (const table of tables) {
    if (Array.isArray(table.dependencies)) {
      for (const dep of table.dependencies) {
        const name = String(dep).match(/name\s*=\s*"([^"]+)"/)?.[1] || String(dep).split(/\s+/)[0];
        if (table === root || String(table.source || "").includes("virtual")) runtimeNames.add(name.replace(/"/g, ""));
      }
    }
  }
  const devBlock = text.match(/\[package\.dev-dependencies\][\s\S]*?(?=\n\[\[|\n\[manifest\]|$)/);
  if (devBlock) {
    for (const match of devBlock[0].matchAll(/name\s*=\s*"([^"]+)"/g)) devNames.add(match[1]);
  }
  const map = new Map();
  for (const table of tables) {
    if (!table.version || String(table.source || "").includes("virtual")) continue;
    let scope = "unknown";
    if (runtimeNames.has(table.name)) scope = "runtime";
    else if (devNames.has(table.name)) scope = "dev";
    addHit(map, `PyPI|${table.name}|${table.version}`, {
      ecosystem: "PyPI",
      name: table.name,
      version: table.version,
      importer: ".",
      scope,
      lockfile,
    });
  }
  return { ok: true, ecosystem: "PyPI", packages: rowsFrom(map), importers: ["."] };
}

export function parsePipfileLock(text, lockfile = "Pipfile.lock") {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "could not parse lockfile" };
  }
  const map = new Map();
  for (const [section, scope] of [["default", "runtime"], ["develop", "dev"]]) {
    for (const [name, body] of Object.entries(json[section] || {})) {
      const version = String(body?.version || "").replace(/^==/, "");
      if (!version) continue;
      addHit(map, `PyPI|${name}|${version}`, { ecosystem: "PyPI", name, version, importer: ".", scope, lockfile });
    }
  }
  return { ok: true, ecosystem: "PyPI", packages: rowsFrom(map), importers: ["."] };
}

export function parseGemfileLock(text, lockfile = "Gemfile.lock") {
  const specs = text.split(/^PLATFORMS\b/m)[0] || "";
  const gem = specs.split(/^GEM\b/m)[1] || "";
  const map = new Map();
  for (const match of gem.matchAll(/^\s{4}(\S+)\s+\(([^)]+)\)/gm)) {
    addHit(map, `RubyGems|${match[1]}|${match[2]}`, {
      ecosystem: "RubyGems",
      name: match[1],
      version: match[2],
      importer: ".",
      scope: "unknown",
      lockfile,
    });
  }
  if (!map.size && text.trim()) return { ok: false, reason: "could not parse lockfile" };
  return { ok: true, ecosystem: "RubyGems", packages: rowsFrom(map), importers: ["."] };
}

export function parseComposerLock(text, lockfile = "composer.lock") {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "could not parse lockfile" };
  }
  const map = new Map();
  for (const [section, scope] of [["packages", "runtime"], ["packages-dev", "dev"]]) {
    for (const pkg of json[section] || []) {
      if (!pkg?.name || !pkg.version) continue;
      const version = String(pkg.version).replace(/^v/, "");
      addHit(map, `Packagist|${pkg.name}|${version}`, {
        ecosystem: "Packagist",
        name: pkg.name,
        version,
        importer: ".",
        scope,
        lockfile,
      });
    }
  }
  return { ok: true, ecosystem: "Packagist", packages: rowsFrom(map), importers: ["."] };
}

export function readLockfile(file, manifests = []) {
  const base = file.path.split("/").pop();
  if (base === "pnpm-lock.yaml") return parsePnpmLock(file.text, file.path);
  if (base === "package-lock.json" || base === "npm-shrinkwrap.json") return parseNpmLock(file.text, file.path);
  if (base === "yarn.lock") return parseYarnLock(file.text, file.path, manifests);
  if (base === "Cargo.lock") return parseCargoLock(file.text, file.path, manifests);
  if (base === "go.sum") return parseGoSum(file.text, file.path);
  if (base === "poetry.lock") return parsePoetryLock(file.text, file.path);
  if (base === "uv.lock") return parseUvLock(file.text, file.path);
  if (base === "Pipfile.lock") return parsePipfileLock(file.text, file.path);
  if (base === "Gemfile.lock") return parseGemfileLock(file.text, file.path);
  if (base === "composer.lock") return parseComposerLock(file.text, file.path);
  return { ok: false, reason: "unsupported lockfile format" };
}

function exactNpmSpec(spec) {
  const text = String(spec).trim();
  if (/^(\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?)$/.test(text)) return text;
  const equal = text.match(/^=(\d+\.\d+\.\d+)$/);
  return equal ? equal[1] : null;
}

export function exactPinsWithoutLockfile(files, covered) {
  const hits = [];
  const coveredNames = new Set(covered.map((item) => `${item.ecosystem}|${item.name}`));
  for (const file of files) {
    if (file.path.endsWith("package.json")) {
      let json;
      try {
        json = JSON.parse(file.text);
      } catch {
        continue;
      }
      for (const [section, scope] of [["dependencies", "runtime"], ["devDependencies", "dev"]]) {
        for (const [name, spec] of Object.entries(json[section] || {})) {
          const version = exactNpmSpec(spec);
          if (!version || coveredNames.has(`npm|${name}`)) continue;
          hits.push({ ecosystem: "npm", name, version, lockfile: file.path, importers: ["."], scope, declared: true });
        }
      }
    }
    if (/requirements.*\.txt$/.test(file.path)) {
      for (const line of file.text.split(/\r?\n/)) {
        const match = line.match(/^([A-Za-z0-9_.-]+)\s*==\s*([0-9][^\s#]+)/);
        if (!match || coveredNames.has(`PyPI|${match[1]}`)) continue;
        hits.push({ ecosystem: "PyPI", name: match[1], version: match[2], lockfile: file.path, importers: ["."], scope: "unknown", declared: true });
      }
    }
  }
  return hits;
}

export function lockfileNames() {
  return [...LOCKFILE_NAMES];
}
