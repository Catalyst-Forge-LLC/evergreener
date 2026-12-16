// Jailed git reads. Only tracked files inside the resolved repo root can be read.

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function toPosix(p) {
  return p.split(path.sep).join("/");
}

export function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function isSecretPath(rel) {
  const base = rel.split("/").pop()?.toLowerCase() ?? "";
  return (
    /^\.env(\..*)?$/.test(base) ||
    /\.(secret|pem|key|pfx|p12)$/.test(base) ||
    /^id_(rsa|dsa|ed25519|ecdsa)/.test(base) ||
    base === ".npmrc" ||
    base === ".netrc" ||
    base === "webhook.secret"
  );
}

const VENDORED_DIRS = new Set(["node_modules", "vendor", "third_party", "third-party", "bower_components"]);

export function isVendoredPath(rel) {
  return String(rel || "").split("/").some((part) => VENDORED_DIRS.has(part));
}

/**
 * Fixture trees the scan skips unless `--include-fixtures` or config `include_fixtures` is set.
 * Segment match, after `\` is normalized, so `tests/fixtures/a.json` is a fixture and `tests/a.test.ts` is not.
 * `tests/` itself stays in the scan. Names follow the sample-path and past-date classifiers.
 */
const FIXTURE_DIRS = new Set(["fixture", "fixtures", "__fixtures__", "testdata", "demo-runs"]);

export function isFixturePath(rel) {
  return String(rel || "")
    .replace(/\\/g, "/")
    .split("/")
    .some((part) => FIXTURE_DIRS.has(part));
}

/** True when git itself ignores this path. Cached per repo. */
export function ignoreChecker(repo) {
  const cache = new Map();
  return (rel) => {
    const clean = String(rel || "").replace(/\\/g, "/");
    if (!clean || cache.has(clean)) return cache.get(clean) === true;
    let ignored = false;
    try {
      execFileSync("git", ["check-ignore", "-q", "--", clean], {
        cwd: repo,
        stdio: "ignore",
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      });
      ignored = true;
    } catch {
      ignored = false;
    }
    cache.set(clean, ignored);
    return ignored;
  };
}

export class JailError extends Error {
  constructor(message) {
    super(message);
    this.name = "JailError";
  }
}

export function resolveRepo(dir) {
  const abs = path.resolve(dir);
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new JailError("repo does not exist: " + abs);
  }
  if (!stat.isDirectory()) throw new JailError("repo is not a directory: " + abs);
  const real = fs.realpathSync(abs);
  try {
    execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: real,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    throw new JailError("not a git repository: " + real);
  }
  return real;
}

function git(repo, args, encoding = "utf8") {
  return execFileSync("git", args, {
    cwd: repo,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    encoding,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const LOCKFILE_NAMES = [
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
];

export function listUntrackedLockfiles(repo) {
  const names = new Set(LOCKFILE_NAMES);
  const collect = (args) => {
    try {
      const buf = git(repo, args, "buffer");
      return buf.toString("utf8").split("\0").map((item) => item.replace(/\\/g, "/")).filter(Boolean);
    } catch {
      return [];
    }
  };
  const plain = collect(["-c", "core.quotepath=false", "ls-files", "-z", "--others", "--exclude-standard"]);
  const ignored = collect(["-c", "core.quotepath=false", "ls-files", "-z", "--others", "--ignored", "--exclude-standard"]);
  const out = [];
  const seen = new Set();
  for (const rel of plain) {
    if (!names.has(rel.split("/").pop()) || seen.has(rel) || isVendoredPath(rel)) continue;
    seen.add(rel);
    out.push({ path: rel, reason: "untracked: not committed" });
  }
  for (const rel of ignored) {
    if (!names.has(rel.split("/").pop()) || seen.has(rel) || isVendoredPath(rel)) continue;
    seen.add(rel);
    out.push({ path: rel, reason: "untracked: gitignored" });
  }
  return out;
}

export function listTracked(repo) {
  const buf = git(repo, ["-c", "core.quotepath=false", "ls-files", "-z"], "buffer");
  const text = buf.toString("utf8");
  return text.split("\0").map((item) => item.trim()).filter(Boolean).map((item) => item.replace(/\\/g, "/"));
}

export function assertOutside(repo, outDir) {
  const out = path.resolve(outDir);
  if (isInside(out, repo)) {
    throw new JailError("refusing --out inside the scanned repo: " + out);
  }
  return out;
}

function trackedSet(repo, tracked) {
  return tracked ?? new Set(listTracked(repo));
}

export function readTracked(repo, rel, tracked) {
  const clean = String(rel ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
  if (!clean || clean.includes("\0") || path.posix.isAbsolute(clean) || path.win32.isAbsolute(clean)) {
    throw new JailError("refusing path: " + rel);
  }
  if (clean.split("/").some((part) => part === "..")) throw new JailError("refusing path traversal: " + clean);
  if (isSecretPath(clean)) throw new JailError("refusing secret-like file: " + clean);
  const known = trackedSet(repo, tracked);
  if (!known.has(clean)) throw new JailError("refusing untracked path: " + clean);
  const abs = path.resolve(repo, clean);
  if (!isInside(abs, repo)) throw new JailError("refusing path outside repo: " + clean);
  const real = fs.realpathSync(abs);
  if (!isInside(real, repo)) throw new JailError("refusing symlink outside repo: " + clean);
  return { path: clean, text: fs.readFileSync(real, "utf8"), bytes: fs.statSync(real).size, sha1: sha1File(real) };
}

function sha1File(file) {
  return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
}

export function fileSha1(buf) {
  return crypto.createHash("sha1").update(buf).digest("hex");
}

export function searchRepo(repo, query, tracked, limit = 40) {
  const needle = String(query ?? "").trim();
  if (!needle) return [];
  const known = trackedSet(repo, tracked);
  const hits = [];
  for (const rel of known) {
    if (isSecretPath(rel)) continue;
    let text;
    try {
      text = readTracked(repo, rel, known).text;
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes(needle)) continue;
      hits.push({ path: rel, line: i + 1, text: lines[i].slice(0, 400) });
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

export function gitLog(repo, rel, limit = 5) {
  const clean = String(rel ?? "").replace(/\\/g, "/");
  if (!clean || isSecretPath(clean)) throw new JailError("refusing git log for " + rel);
  try {
    return git(repo, ["log", "-n", String(limit), "--date=short", "--pretty=format:%h %ad %s", "--", clean]).trim();
  } catch (err) {
    throw new JailError("git log failed for " + clean + ": " + (err.stderr?.toString() || err.message));
  }
}

export function gitBlame(repo, rel, line) {
  const clean = String(rel ?? "").replace(/\\/g, "/");
  const n = Number(line);
  if (!clean || isSecretPath(clean) || !Number.isInteger(n) || n < 1) throw new JailError("refusing git blame");
  try {
    return git(repo, ["blame", "-L", `${n},${n}`, "--date=short", "--", clean]).trim();
  } catch (err) {
    throw new JailError("git blame failed for " + clean + ": " + (err.stderr?.toString() || err.message));
  }
}

export function commitDates(repo, paths) {
  const dates = {};
  for (const rel of paths) {
    try {
      const out = git(repo, ["log", "-1", "--format=%cI", "--", rel]).trim();
      if (out) dates[rel] = out;
    } catch {
      /* uncommitted or missing history */
    }
  }
  return dates;
}
