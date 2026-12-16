// Deterministic checks. No network unless the caller passes fetchImpl.

import { isAgentPath, passFor } from "./classify.mjs";
import { isFixturePath } from "./repo-tools.mjs";

export const EOL_TABLES = {
  node: [
    { major: "16", end: "2023-09-11" },
    { major: "18", end: "2025-04-30" },
    { major: "20", end: "2026-04-30" },
    { major: "22", end: "2027-04-30" },
    { major: "24", end: "2028-04-30" },
    { major: "26", end: "2029-04-30" },
  ],
  python: [
    { major: "3.8", end: "2024-10-07" },
    { major: "3.9", end: "2025-10-31" },
    { major: "3.10", end: "2026-10-31" },
    { major: "3.11", end: "2027-10-31" },
    { major: "3.12", end: "2028-10-31" },
    { major: "3.13", end: "2029-10-31" },
  ],
  go: [
    { major: "1.21", end: "2024-08-13" },
    { major: "1.22", end: "2025-02-11" },
    { major: "1.23", end: "2025-08-12" },
    { major: "1.24", end: "2026-02-10" },
    { major: "1.25", end: "2026-08-12" },
    { major: "1.26", end: "2027-02-10" },
    { major: "1.27", end: "2027-08-11" },
  ],
  ruby: [
    { major: "3.1", end: "2025-03-31" },
    { major: "3.2", end: "2026-03-31" },
    { major: "3.3", end: "2027-03-31" },
    { major: "3.4", end: "2028-03-31" },
  ],
  php: [
    { major: "8.0", end: "2023-11-26" },
    { major: "8.1", end: "2025-12-31" },
    { major: "8.2", end: "2026-12-31" },
    { major: "8.3", end: "2027-12-31" },
    { major: "8.4", end: "2028-12-31" },
  ],
};

const LEGACY_FILES = [
  [".travis.yml", "Travis CI config is a retired format"],
  ["tslint.json", "TSLint config is a retired format"],
  ["appveyor.yml", "AppVeyor config is a retired format"],
  [".jshintrc", "JSHint config is a retired format"],
];

const RETIRED_ACTIONS = [
  [/actions\/checkout@v[123]\b/i, "actions/checkout below v4"],
  [/actions\/setup-node@v[123]\b/i, "actions/setup-node below v4"],
  [/ubuntu-20\.04/i, "ubuntu-20.04 runner"],
];

const ENV_READ = [
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
  /os\.getenv\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
  /os\.Getenv\(\s*"([A-Z][A-Z0-9_]*)"/g,
];

const ENV_IGNORE = new Set(["NODE_ENV", "CI", "PATH", "HOME", "USER", "PWD"]);

export const MECHANICAL_IDS = [
  "eol-runtime-ci",
  "env-example-drift",
  "closed-todo",
  "stale-media",
  "inactive-codeowners",
  "past-test-dates",
  "verify-by",
];

export const NETWORK_IDS = ["dead-links"];

export function surfaceFor(rel) {
  return passFor(String(rel || "").replace(/\\/g, "/"));
}

function compareMajor(a, b) {
  const as = String(a).split(".").map((part) => Number(part) || 0);
  const bs = String(b).split(".").map((part) => Number(part) || 0);
  const n = Math.max(as.length, bs.length);
  for (let i = 0; i < n; i++) {
    const delta = (as[i] || 0) - (bs[i] || 0);
    if (delta) return delta;
  }
  return 0;
}

function majorToken(token, ecosystem) {
  const text = String(token || "").trim().replace(/^v/, "");
  if (ecosystem === "node") {
    const match = text.match(/(\d{2})/);
    return match ? match[1] : null;
  }
  const match = text.match(/(\d+\.\d+)/);
  return match ? match[1] : null;
}

function satisfiesOne(part, major, ecosystem) {
  const text = part.trim().replace(/^v/, "");
  const op = text.match(/^(>=|<=|>|<|\^|~|=)/);
  const rest = op ? text.slice(op[1].length) : text;
  const got = majorToken(rest, ecosystem);
  if (!got) return false;
  if (!op || op[1] === "=" || op[1] === "^" || op[1] === "~") return got === major;
  const cmp = compareMajor(major, got);
  if (op[1] === ">=") return cmp >= 0;
  if (op[1] === "<=") return cmp <= 0;
  if (op[1] === ">") return cmp > 0;
  return cmp < 0;
}

function satisfies(token, major, ecosystem) {
  const text = String(token || "").trim().replace(/^['"]|['"]$/g, "");
  if (!text) return false;
  if (text.includes("||")) return text.split("||").some((part) => satisfies(part.trim(), major, ecosystem));
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === 1 && !/^(>=|<=|>|<|\^|~|=)/.test(parts[0])) return majorToken(parts[0], ecosystem) === major;
  return parts.every((part) => satisfiesOne(part, major, ecosystem));
}

export function eolHit(token, ecosystem, now, tables = EOL_TABLES) {
  const rows = tables[ecosystem] || [];
  if (!rows.length || token == null || token === "") return null;
  const satisfying = rows.map((row) => row.major).filter((major) => satisfies(token, major, ecosystem));
  if (!satisfying.length) {
    const exact = majorToken(token, ecosystem);
    const oldest = rows[0];
    if (exact && oldest && compareMajor(exact, oldest.major) < 0) return { major: exact, end: oldest.end, ecosystem };
    return null;
  }
  const day = isoDay(now);
  const live = satisfying.filter((major) => {
    const row = rows.find((item) => item.major === major);
    return row && day <= row.end;
  });
  if (live.length) return null;
  const newest = satisfying.slice().sort(compareMajor).at(-1);
  const row = rows.find((item) => item.major === newest);
  return row ? { major: row.major, end: row.end, ecosystem } : null;
}

export async function refreshEolTables(fetchImpl, base = process.env.EVERGREEN_EOL_BASE || "https://endoflife.date") {
  const tables = structuredClone(EOL_TABLES);
  const products = { node: "nodejs", python: "python", go: "go", ruby: "ruby", php: "php" };
  for (const [ecosystem, product] of Object.entries(products)) {
    try {
      const res = await fetchImpl(String(base).replace(/\/+$/, "") + "/api/" + product + ".json");
      if (!res.ok) continue;
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows.length) continue;
      const merged = [];
      for (const row of rows) {
        if (!row?.cycle) continue;
        if (row.eol === false) merged.push({ major: String(row.cycle), end: "2999-01-01" });
        else if (typeof row.eol === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.eol)) merged.push({ major: String(row.cycle), end: row.eol.slice(0, 10) });
      }
      if (merged.length) tables[ecosystem] = merged.sort((a, b) => compareMajor(a.major, b.major));
    } catch {
      /* static table stays */
    }
  }
  return tables;
}

function surfaceOf(file) {
  return file.surface || surfaceFor(file.path);
}

function finding(partial) {
  return {
    lane: "mechanical",
    severity: "medium",
    confidence: 1,
    lines: "1",
    evidence: "",
    suggested_update: "",
    age_days: null,
    ...partial,
  };
}

function lineOf(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

function isoDay(now) {
  return now.toISOString().slice(0, 10);
}

function ageDays(iso, now) {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  return Math.floor((now.getTime() - then.getTime()) / 86_400_000);
}

function pushEol(out, file, token, ecosystem, now, tables, title) {
  const row = eolHit(token, ecosystem, now, tables);
  if (!row) return;
  const index = file.text.indexOf(String(token).replace(/^['"]|['"]$/g, "")) >= 0 ? file.text.indexOf(String(token).slice(0, 12)) : file.text.indexOf(row.major);
  out.push(finding({
    check: "eol-runtime-ci",
    file: file.path,
    surface: "runtime",
    severity: "high",
    title,
    lines: String(lineOf(file.text, Math.max(index, 0))),
    evidence: `${ecosystem} ${row.major} ended support on ${row.end}. Pin: ${String(token).trim()}.`,
    suggested_update: `Move off ${ecosystem} ${row.major}, which ended on ${row.end}.`,
  }));
}

const PM_BUILTINS = new Set([
  "add", "approve-builds", "audit", "bin", "cache", "ci", "cit", "config", "create", "dedupe",
  "deprecate", "dist-tag", "dlx", "doctor", "exec", "explore", "fund", "help", "import", "info",
  "init", "install", "install-test", "link", "login", "logout", "ls", "npm", "npx", "outdated",
  "pack", "ping", "pnpm", "pnpx", "prefix", "prune", "publish", "rebuild", "remove", "restart",
  "root", "run", "search", "star", "start", "stop", "test", "unlink", "unstar", "update",
  "version", "view", "whoami", "why", "yarn",
]);

function isSamplePath(rel) {
  const parts = String(rel || "").replace(/\\/g, "/").split("/");
  return parts.some((part) => part === "tests") || isFixturePath(rel);
}

function isAgentDoc(rel) {
  if (!isAgentPath(rel)) return false;
  if (rel === "engine/mechanical.mjs" || (rel.endsWith("/mechanical.mjs") && rel.includes("/engine/"))) return false;
  return !isSamplePath(rel);
}

function lineHasTodo(line) {
  const withoutNames = String(line).replace(/\b(?:TODO|FIXME)\.md\b/g, "");
  return /\b(TODO|FIXME)\b/.test(withoutNames);
}

function todoPathToken(line) {
  const match = String(line).match(/`([^`\n]*)`/);
  if (!match) return null;
  const raw = match[1].trim();
  if (!raw || /[\s${}()]/.test(raw)) return null;
  const token = raw.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!/^[\w.@+-]+(?:\/[\w.@+-]+)+$/.test(token)) return null;
  return token;
}

function posixJoin(dir, rel) {
  const parts = [];
  for (const part of `${dir}/${rel}`.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join("/");
}

function skipPathToken(token) {
  if (!token || token.includes("${") || token.includes(" ") || token.includes("*")) return true;
  if (/^https?:\/\//i.test(token)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(token)) return true;
  if (/^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,}$/i.test(token)) return true;
  if (/^[A-Za-z0-9.-]+:\d+$/.test(token)) return true;
  if (/^v?\d+\.\d+(\.\d+)?([-+][0-9A-Za-z.-]+)?$/.test(token)) return true;
  return false;
}

function pathExists(token, filePath, tracked) {
  const clean = token.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!clean) return false;
  const dir = filePath.split("/").slice(0, -1).join("/");
  const relative = posixJoin(dir, clean);
  const candidates = [clean];
  if (relative && !candidates.includes(relative)) candidates.push(relative);
  for (const cand of candidates) {
    if (tracked.has(cand)) return true;
    const prefix = cand + "/";
    for (const item of tracked) {
      if (item.startsWith(prefix)) return true;
    }
  }
  if (!clean.includes("/")) {
    for (const item of tracked) {
      if (item === clean || item.endsWith("/" + clean)) return true;
    }
  }
  return false;
}

function lineAt(text, index) {
  const before = text.slice(0, index);
  const start = before.lastIndexOf("\n");
  const rest = text.slice(index);
  const rel = rest.indexOf("\n");
  const end = rel < 0 ? text.length : index + rel;
  return text.slice(start + 1, end);
}

function hypotheticalPath(text, index) {
  const line = lineAt(text, index);
  return /\bif\b/i.test(line) && /\bexists?\b/i.test(line);
}

function bareOutputBesideIgnoredDir(token, file, index, isIgnored) {
  if (token.includes("/")) return false;
  const line = lineAt(file.text, index);
  for (const other of codeSpans(line)) {
    const dir = other.text.replace(/\\/g, "/").replace(/\/+$/, "");
    if (!dir || dir === token) continue;
    if (!pathIgnored(dir, isIgnored)) continue;
    if (pathIgnored(dir + "/" + token.replace(/^\.\//, ""), isIgnored)) return true;
  }
  return false;
}

function pathIgnored(token, isIgnored) {
  if (typeof isIgnored !== "function") return false;
  const clean = token.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  const parts = clean.split("/").filter(Boolean);
  for (let i = 1; i <= parts.length; i++) {
    const prefix = parts.slice(0, i).join("/");
    if (isIgnored(prefix) || isIgnored(prefix + "/")) return true;
  }
  return false;
}

function codeSpans(text) {
  const spans = [];
  const fenced = [];
  const fence = /```[^\n]*\n([\s\S]*?)```/g;
  let match;
  while ((match = fence.exec(text))) {
    fenced.push([match.index, match.index + match[0].length]);
    spans.push({ text: match[1], index: match.index });
  }
  const inline = /`([^`\n]+)`/g;
  while ((match = inline.exec(text))) {
    if (fenced.some(([start, end]) => match.index >= start && match.index < end)) continue;
    spans.push({ text: match[1], index: match.index });
  }
  return spans;
}

function scriptNames(span) {
  const names = [];
  const re = /(?:^|[^\w.-])(?:npm|pnpm|yarn)\s+(?:run\s+)?([A-Za-z][\w:-]*)/g;
  let match;
  while ((match = re.exec(span))) names.push(match[1]);
  return names;
}

/**
 * @param {{
 *   files: { path: string, text: string, surface?: string }[],
 *   now?: Date,
 *   dates?: Record<string, string>,
 *   network?: boolean,
 *   fetchImpl?: Function | null,
 *   only?: Set<string> | null,
 *   pinned?: string[],
 *   passes?: Set<string> | null,
 *   eolTables?: object | null,
 *   isIgnored?: ((rel: string) => boolean) | null,
 *   includeFixtures?: boolean,
 * }} opts
 */
export function runMechanical({ files: inputFiles = [], now = new Date(), dates = {}, network = false, fetchImpl = null, only = null, pinned = [], passes = null, eolTables = null, isIgnored = null, includeFixtures = false }) {
  const files = includeFixtures ? inputFiles : inputFiles.filter((file) => !isFixturePath(file.path));
  const want = only instanceof Set ? only : only ? new Set(only) : null;
  const enabled = (id) => !want || want.has(id);
  const pinnedSet = new Set(pinned);
  const tracked = new Set(files.map((file) => file.path));
  const byPath = new Map(files.map((file) => [file.path, file]));
  const out = [];
  const day = isoDay(now);

  const tables = eolTables || EOL_TABLES;
  const passOk = (file) => {
    if (!passes) return true;
    const pass = file.surface || surfaceFor(file.path);
    return passes.has(pass);
  };
  const byFile = new Set(["closed-todo", "verify-by"]);
  const allow = (file, id) => enabled(id) && !pinnedSet.has(file.path) && !(NETWORK_IDS.includes(id) && !network) && (!byFile.has(id) || passOk(file));

  if (enabled("eol-runtime-ci")) {
    const pkg = byPath.get("package.json");
    if (pkg && !pinnedSet.has("package.json")) {
      try {
        const json = JSON.parse(pkg.text);
        if (typeof json.engines?.node === "string") pushEol(out, pkg, json.engines.node, "node", now, tables, `Node ${json.engines.node} is past end of life`);
      } catch {
        /* invalid package.json is ignored */
      }
    }
    for (const name of [".nvmrc", ".node-version"]) {
      const file = byPath.get(name);
      if (file && !pinnedSet.has(name)) pushEol(out, file, file.text.trim(), "node", now, tables, `${name} pins an end-of-life Node`);
    }
    const tools = byPath.get(".tool-versions");
    if (tools && !pinnedSet.has(tools.path)) {
      for (const line of tools.text.split(/\r?\n/)) {
        const match = line.match(/^(nodejs|node|python|ruby|golang|go|php)\s+(\S+)/);
        if (!match) continue;
        const ecosystem = match[1] === "nodejs" || match[1] === "node" ? "node" : match[1] === "golang" ? "go" : match[1];
        pushEol(out, tools, match[2], ecosystem, now, tables, `${ecosystem} ${match[2]} in .tool-versions is past end of life`);
      }
    }
    for (const file of files) {
      if (file.path.endsWith("pyproject.toml") && !pinnedSet.has(file.path)) {
        const requires = file.text.match(/requires-python\s*=\s*["']([^"']+)["']/);
        if (requires) pushEol(out, file, requires[1], "python", now, tables, `requires-python ${requires[1]} only allows end-of-life Python`);
      }
      if (file.path.endsWith("go.mod") && !pinnedSet.has(file.path)) {
        const go = file.text.match(/^go\s+(\d+\.\d+(?:\.\d+)?)/m);
        if (go) pushEol(out, file, ">=" + go[1], "go", now, tables, `go ${go[1]} only matches end-of-life Go`);
      }
      if (!allow(file, "eol-runtime-ci")) continue;
      if (file.path.startsWith(".github/workflows/")) {
        for (const [re, label] of RETIRED_ACTIONS) {
          const match = re.exec(file.text);
          if (!match) continue;
          out.push(finding({
            check: "eol-runtime-ci",
            file: file.path,
            surface: "runtime",
            severity: "high",
            title: `Retired CI pin: ${label}`,
            lines: String(lineOf(file.text, match.index)),
            evidence: `Found "${match[0]}" in ${file.path}.`,
            suggested_update: `Replace ${match[0]} with a current major version.`,
          }));
        }
        for (const match of file.text.matchAll(/(node-version|python-version|go-version|ruby-version):\s*['"]?([0-9][^'"\s]*)/g)) {
          const ecosystem = match[1] === "node-version" ? "node" : match[1] === "python-version" ? "python" : match[1] === "go-version" ? "go" : "ruby";
          pushEol(out, file, match[2], ecosystem, now, tables, `CI pins end-of-life ${ecosystem} ${match[2]}`);
        }
      }
      if (/^dockerfile/i.test(file.path.split("/").pop() || "")) {
        const from = file.text.match(/^FROM\s+(\S+)/im);
        if (!from) continue;
        const image = from[1];
        const node = image.match(/node:(\d+)/i);
        const python = image.match(/python:(\d+\.\d+)/i);
        const go = image.match(/golang:(\d+\.\d+)/i);
        const ruby = image.match(/ruby:(\d+\.\d+)/i);
        const php = image.match(/php:(\d+\.\d+)/i);
        if (node) pushEol(out, file, node[1], "node", now, tables, `Dockerfile uses end-of-life Node ${node[1]}`);
        if (python) pushEol(out, file, python[1], "python", now, tables, `Dockerfile uses end-of-life Python ${python[1]}`);
        if (go) pushEol(out, file, go[1], "go", now, tables, `Dockerfile uses end-of-life Go ${go[1]}`);
        if (ruby) pushEol(out, file, ruby[1], "ruby", now, tables, `Dockerfile uses end-of-life Ruby ${ruby[1]}`);
        if (php) pushEol(out, file, php[1], "php", now, tables, `Dockerfile uses end-of-life PHP ${php[1]}`);
      }
    }
  }

  if (enabled("env-example-drift")) {
    const example = byPath.get(".env.example");
    if (example && !pinnedSet.has(".env.example")) {
      const keys = [];
      for (const line of example.text.split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Z][A-Z0-9_]*)=/);
        if (match) keys.push(match[1]);
      }
      const used = new Set();
      for (const file of files) {
        if (file.path === ".env.example") continue;
        for (const re of ENV_READ) {
          re.lastIndex = 0;
          let match;
          while ((match = re.exec(file.text))) used.add(match[1]);
        }
      }
      for (const key of keys) {
        if (ENV_IGNORE.has(key) || used.has(key)) continue;
        out.push(finding({
          check: "env-example-drift",
          file: ".env.example",
          surface: "runtime",
          title: `${key} is documented but no longer read`,
          lines: String(example.text.split(/\r?\n/).findIndex((line) => line.startsWith(key + "=")) + 1),
          evidence: `${key} is in .env.example and does not appear as an env read in tracked files.`,
          suggested_update: `Remove ${key} from .env.example, or read it where the feature still needs it.`,
        }));
      }
      for (const key of used) {
        if (ENV_IGNORE.has(key) || keys.includes(key)) continue;
        out.push(finding({
          check: "env-example-drift",
          file: ".env.example",
          surface: "runtime",
          severity: "low",
          title: `${key} is read in code and missing from .env.example`,
          lines: "1",
          evidence: `${key} is read from the environment and is not listed in .env.example.`,
          suggested_update: `Add ${key} to .env.example with a placeholder and a one-line comment.`,
        }));
      }
    }
  }

  if (enabled("closed-todo")) {
    for (const file of files) {
      if (!allow(file, "closed-todo") || isSamplePath(file.path)) continue;
      const lines = file.text.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (!lineHasTodo(line)) return;
        const dated = line.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
        if (dated && dated[1] < day) {
          out.push(finding({
            check: "closed-todo",
            file: file.path,
            surface: surfaceOf(file),
            title: `TODO date ${dated[1]} has passed`,
            lines: String(index + 1),
            evidence: line.trim().slice(0, 240),
            suggested_update: `Resolve or remove the TODO. The date ${dated[1]} is before ${day}.`,
            age_days: ageDays(dated[1], now),
          }));
        }
        const token = todoPathToken(line);
        if (token && !tracked.has(token)) {
          out.push(finding({
            check: "closed-todo",
            file: file.path,
            surface: surfaceOf(file),
            title: `TODO points at a missing path`,
            lines: String(index + 1),
            evidence: `${line.trim().slice(0, 180)} — \`${token}\` is not a tracked file.`,
            suggested_update: `Update the TODO. \`${token}\` is not in this repo.`,
          }));
        }
      });
    }
  }

  if (enabled("stale-media")) {
    const readme = byPath.get("README.md");
    if (readme && !pinnedSet.has("README.md")) {
      const newestCode = files
        .filter((file) => surfaceOf(file) === "code" && dates[file.path])
        .map((file) => new Date(dates[file.path]).getTime())
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => b - a)[0];
      const re = /!\[[^\]]*]\(([^)\s]+)\)/g;
      let match;
      while ((match = re.exec(readme.text))) {
        const target = match[1].replace(/\\/g, "/");
        if (/^https?:/.test(target)) continue;
        const mediaDate = dates[target];
        if (!mediaDate || !newestCode) continue;
        const lag = newestCode - new Date(mediaDate).getTime();
        if (lag < 180 * 86_400_000) continue;
        out.push(finding({
          check: "stale-media",
          file: "README.md",
          surface: "media",
          severity: "low",
          title: `README media lags the code: ${target}`,
          lines: String(lineOf(readme.text, match.index)),
          evidence: `${target} was last committed ${mediaDate.slice(0, 10)}. Newer code commits are at least 180 days later.`,
          suggested_update: `Refresh or remove the screenshot ${target}.`,
          age_days: ageDays(mediaDate, now),
        }));
      }
    }
  }

  if (enabled("inactive-codeowners")) {
    const owners = byPath.get("CODEOWNERS") || byPath.get(".github/CODEOWNERS");
    if (owners && !pinnedSet.has(owners.path)) {
      owners.text.split(/\r?\n/).forEach((line, index) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) return;
        const [pattern] = trimmed.split(/\s+/);
        if (!pattern || pattern.includes("*")) return;
        const rel = pattern.replace(/^\//, "");
        if (!tracked.has(rel)) {
          out.push(finding({
            check: "inactive-codeowners",
            file: owners.path,
            surface: "governance",
            title: `CODEOWNERS path is missing: ${rel}`,
            lines: String(index + 1),
            evidence: trimmed,
            suggested_update: `Remove or retarget ${rel} in CODEOWNERS.`,
          }));
          return;
        }
        if (dates[rel]) {
          const days = ageDays(dates[rel], now);
          if (days != null && days > 365) {
            out.push(finding({
              check: "inactive-codeowners",
              file: owners.path,
              surface: "governance",
              severity: "low",
              title: `CODEOWNERS path has no commit in a year: ${rel}`,
              lines: String(index + 1),
              evidence: `${rel} last changed ${dates[rel].slice(0, 10)}, ${days} days ago.`,
              suggested_update: `Confirm the owners for ${rel} still review that path.`,
              age_days: days,
            }));
          }
        }
      });
    }
  }

  if (enabled("past-test-dates")) {
    for (const file of files) {
      if (!allow(file, "past-test-dates")) continue;
      const lines = file.text.split(/\r?\n/);
      const isTest = /\.(test|spec)\./.test(file.path) || file.path.includes("__tests__/");
      // tests/ and fixtures/ hold the check's own examples and deliberate skips.
      if (isTest && !isSamplePath(file.path)) {
        lines.forEach((line, index) => {
          if (!/\b(it|test|describe)\.skip\b|\bxit\b|\bxtest\b|pytest\.mark\.skip/.test(line)) return;
          const around = [lines[index - 1] ?? "", line, lines[index + 1] ?? ""].join(" ");
          if (/\b(until|because|reason|todo|fixme|note)\b/i.test(around)) return;
          out.push(finding({
            check: "past-test-dates",
            file: file.path,
            surface: "code",
            title: "Skipped test has no active note",
            lines: String(index + 1),
            evidence: line.trim().slice(0, 240),
            suggested_update: "Add a one-line reason on the skip, or unskip the test.",
          }));
        });
      }
      if (!isFixturePath(file.path)) continue;
      lines.forEach((line, index) => {
        const dated = line.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
        if (!dated || dated[1] >= day) return;
        out.push(finding({
          check: "past-test-dates",
          file: file.path,
          surface: "code",
          severity: "low",
          title: `Fixture date ${dated[1]} is in the past`,
          lines: String(index + 1),
          evidence: line.trim().slice(0, 240),
          suggested_update: `Update the fixture date if it was meant to stay in the future. Today is ${day}.`,
          age_days: ageDays(dated[1], now),
        }));
      });
    }
  }

  if (enabled("verify-by")) {
    const re = /evergreen:\s*verify-by\s+(20\d{2}-\d{2}(?:-\d{2})?)/g;
    for (const file of files) {
      if (!allow(file, "verify-by") || isSamplePath(file.path)) continue;
      let match;
      while ((match = re.exec(file.text))) {
        const raw = match[1];
        const due = raw.length === 7 ? raw + "-01" : raw;
        if (day < due) continue;
        out.push(finding({
          check: "verify-by",
          file: file.path,
          surface: surfaceOf(file),
          severity: "medium",
          title: `Verification date ${raw} has arrived`,
          lines: String(lineOf(file.text, match.index)),
          evidence: match[0],
          suggested_update: `Re-check the annotated fact and move or remove the verify-by date.`,
          age_days: ageDays(due, now),
        }));
      }
    }
  }

  if (enabled("legacy-tool-config")) {
    for (const file of files) {
      if (!allow(file, "legacy-tool-config")) continue;
      const base = file.path.split("/").pop();
      const known = LEGACY_FILES.find(([name]) => name === base);
      const eslintrc = base === ".eslintrc" || base.startsWith(".eslintrc.");
      if (!known && !eslintrc) continue;
      out.push(finding({
        check: "legacy-tool-config",
        file: file.path,
        surface: "runtime",
        title: known ? known[1] : "ESLint legacy config; flat config is the current format",
        lines: "1",
        evidence: `${file.path} is a retired tool config.`,
        suggested_update: eslintrc ? "Move this project to eslint.config.js." : `Remove ${file.path} and use the current tool.`,
      }));
    }
  }

  if (enabled("agent-dead-refs")) {
    const scripts = new Set();
    const pkg = byPath.get("package.json");
    if (pkg) {
      try {
        for (const name of Object.keys(JSON.parse(pkg.text).scripts || {})) scripts.add(name);
      } catch {
        /* ignore */
      }
    }
    for (const file of files) {
      if (!allow(file, "agent-dead-refs") || !isAgentDoc(file.path)) continue;
      const seen = new Set();
      for (const span of codeSpans(file.text)) {
        const rel = span.text.replace(/\\/g, "/").replace(/^\.\//, "");
        const scriptHits = scriptNames(span.text);
        if (!skipPathToken(rel) && (rel.includes("/") || /\.[a-z0-9]+$/i.test(rel)) && !seen.has(rel)) {
          seen.add(rel);
          const hypothetical = hypotheticalPath(file.text, span.index);
          const generated = bareOutputBesideIgnoredDir(rel, file, span.index, isIgnored);
          if (!hypothetical && !generated && !pathExists(rel, file.path, tracked) && !pathIgnored(rel, isIgnored)) {
            out.push(finding({
              check: "agent-dead-refs",
              file: file.path,
              surface: "agents",
              title: "Agent file points at a missing path",
              lines: String(lineOf(file.text, span.index)),
              evidence: `\`${rel}\` is named in ${file.path} and is not a tracked file.`,
              suggested_update: `Update ${file.path}. \`${rel}\` is not in this repo.`,
            }));
          }
        }
        if (!scripts.size && !pkg) continue;
        for (const name of scriptHits) {
          if (PM_BUILTINS.has(name) || scripts.has(name) || seen.has("script:" + name)) continue;
          seen.add("script:" + name);
          out.push(finding({
            check: "agent-dead-refs",
            file: file.path,
            surface: "agents",
            severity: "low",
            title: "Agent file names a missing package script",
            lines: String(lineOf(file.text, span.index)),
            evidence: `\`${name}\` is not a script in package.json.`,
            suggested_update: `Add a "${name}" script, or correct the command in ${file.path}.`,
          }));
        }
      }
    }
  }

  return out;
}

export async function runNetworkChecks({ files, fetchImpl, only = null }) {
  if (!fetchImpl) return [];
  const want = only instanceof Set ? only : only ? new Set(only) : null;
  const out = [];
  if (!want || want.has("dead-links")) {
    const seen = new Set();
    for (const file of files) {
      if (!file.path.endsWith(".md")) continue;
      const re = /https?:\/\/[^\s)>\]]+/g;
      let match;
      while ((match = re.exec(file.text))) {
        const url = match[0].replace(/[.,]$/, "");
        if (seen.has(url) || seen.size >= 20) continue;
        seen.add(url);
        try {
          const res = await fetchImpl(url, { method: "HEAD" });
          if (res.status === 404 || res.status === 410) {
            out.push(finding({
              check: "dead-links",
              file: file.path,
              surface: "docs",
              severity: "medium",
              title: `Link returned ${res.status}`,
              lines: String(lineOf(file.text, match.index)),
              evidence: url,
              suggested_update: `Replace or remove ${url}.`,
            }));
          }
        } catch (err) {
          out.push(finding({
            check: "dead-links",
            file: file.path,
            surface: "docs",
            severity: "low",
            title: "Link could not be checked",
            lines: String(lineOf(file.text, match.index)),
            evidence: `${url} — ${err instanceof Error ? err.message : "request failed"}`,
            suggested_update: `Confirm ${url} is still the right address.`,
          }));
        }
      }
    }
  }
  return out;
}
