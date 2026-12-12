// Deterministic checks. No network unless the caller passes fetchImpl.

const EOL_NODE = [
  { major: 16, end: "2023-09-11" },
  { major: 18, end: "2025-04-30" },
  { major: 20, end: "2026-04-30" },
  { major: 22, end: "2027-04-30" },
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

export const NETWORK_IDS = ["dead-links", "archived-deps"];

export function surfaceFor(rel, extra = {}) {
  const path = rel.replace(/\\/g, "/");
  const agent = extra.agentContext ?? ["AGENTS.md", "CLAUDE.md", ".cursorrules"];
  const docs = extra.docs ?? ["README.md"];
  if (agent.some((item) => path === item || path.endsWith("/" + item) || path.startsWith(".cursor/"))) return "agentContext";
  if (path.startsWith(".github/") || path.endsWith(".yml") && path.includes("workflow")) return "ci";
  if (path === "package.json" || path === "pyproject.toml" || path === "go.mod" || path === "Cargo.toml") return "ci";
  if (docs.some((item) => item.endsWith("/**") ? false : path === item || path.endsWith("/" + item))) return "docs";
  if (path.startsWith("docs/") || path.startsWith("site/") || path.endsWith(".md")) return "docs";
  return "code";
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

function nodeMajor(token) {
  const match = String(token).match(/(\d{2})/);
  return match ? Number(match[1]) : null;
}

function nodeIsEol(token, now) {
  const major = nodeMajor(token);
  if (!major) return null;
  const row = EOL_NODE.find((item) => item.major === major);
  if (!row) return null;
  if (isoDay(now) <= row.end) return null;
  return row;
}

export function runMechanical({ files, now = new Date(), dates = {}, network = false, fetchImpl = null, only = null, pinned = [] }) {
  const want = only instanceof Set ? only : only ? new Set(only) : null;
  const enabled = (id) => !want || want.has(id);
  const pinnedSet = new Set(pinned);
  const tracked = new Set(files.map((file) => file.path));
  const byPath = new Map(files.map((file) => [file.path, file]));
  const out = [];
  const day = isoDay(now);

  const allow = (file, id) => enabled(id) && !pinnedSet.has(file.path) && !(NETWORK_IDS.includes(id) && !network);

  if (enabled("eol-runtime-ci")) {
    const pkg = byPath.get("package.json");
    if (pkg && !pinnedSet.has("package.json")) {
      try {
        const json = JSON.parse(pkg.text);
        const pin = json.engines?.node;
        if (typeof pin === "string" && /^\d/.test(pin.trim())) {
          const row = nodeIsEol(pin, now);
          if (row) {
            out.push(finding({
              check: "eol-runtime-ci",
              file: "package.json",
              surface: "ci",
              severity: "high",
              title: `Node ${row.major} is past end of life`,
              lines: String(lineOf(pkg.text, pkg.text.indexOf(pin))),
              evidence: `engines.node is "${pin}". Node ${row.major} ended support on ${row.end}.`,
              suggested_update: `Pin engines.node to a supported line. Node ${row.major} ended on ${row.end}.`,
            }));
          }
        }
      } catch {
        /* package.json is not the mechanical parser's job when it is invalid */
      }
    }
    for (const file of files) {
      if (!allow(file, "eol-runtime-ci")) continue;
      if (!file.path.startsWith(".github/workflows/")) continue;
      for (const [re, label] of RETIRED_ACTIONS) {
        const match = re.exec(file.text);
        if (!match) continue;
        out.push(finding({
          check: "eol-runtime-ci",
          file: file.path,
          surface: "ci",
          severity: "high",
          title: `Retired CI pin: ${label}`,
          lines: String(lineOf(file.text, match.index)),
          evidence: `Found "${match[0]}" in ${file.path}.`,
          suggested_update: `Replace ${match[0]} with a current major version.`,
        }));
      }
      const nodePin = file.text.match(/node-version:\s*['"]?(\d+)/);
      if (nodePin) {
        const row = nodeIsEol(nodePin[1], now);
        if (row) {
          out.push(finding({
            check: "eol-runtime-ci",
            file: file.path,
            surface: "ci",
            severity: "high",
            title: `CI pins EOL Node ${row.major}`,
            lines: String(lineOf(file.text, nodePin.index)),
            evidence: `node-version ${nodePin[1]} ended support on ${row.end}.`,
            suggested_update: `Move node-version off Node ${row.major}.`,
          }));
        }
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
          surface: "docs",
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
          surface: "docs",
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
      if (!allow(file, "closed-todo")) continue;
      const lines = file.text.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (!/\b(TODO|FIXME)\b/.test(line)) return;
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
        const ref = line.match(/`([^`]+)`/);
        if (ref && /[\\/]/.test(ref[1]) && !tracked.has(ref[1].replace(/\\/g, "/"))) {
          out.push(finding({
            check: "closed-todo",
            file: file.path,
            surface: surfaceOf(file),
            title: `TODO points at a missing path`,
            lines: String(index + 1),
            evidence: `${line.trim().slice(0, 180)} — \`${ref[1]}\` is not a tracked file.`,
            suggested_update: `Update the TODO. \`${ref[1]}\` is not in this repo.`,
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
          surface: "docs",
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
            surface: "ci",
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
              surface: "ci",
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
      if (isTest) {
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
      if (!/fixture|testdata|__fixtures__/i.test(file.path)) continue;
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
      if (!allow(file, "verify-by")) continue;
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
  if (!want || want.has("archived-deps")) {
    const pkg = files.find((file) => file.path === "package.json");
    if (pkg) {
      let json;
      try {
        json = JSON.parse(pkg.text);
      } catch {
        json = null;
      }
      const names = Object.keys({ ...json?.dependencies, ...json?.devDependencies }).slice(0, 15);
      for (const name of names) {
        try {
          const res = await fetchImpl("https://registry.npmjs.org/" + encodeURIComponent(name));
          if (!res.ok) continue;
          const body = await res.json();
          const latest = body["dist-tags"]?.latest;
          const deprecated = latest ? body.versions?.[latest]?.deprecated : null;
          if (typeof deprecated === "string" && deprecated) {
            out.push(finding({
              check: "archived-deps",
              file: "package.json",
              surface: "ci",
              severity: "medium",
              title: `${name} is deprecated on npm`,
              lines: "1",
              evidence: deprecated.slice(0, 300),
              suggested_update: `Replace ${name}. npm marks ${latest} deprecated.`,
            }));
          }
        } catch {
          /* a registry miss is not a finding */
        }
      }
    }
  }
  return out;
}
